// Point d'entree des Lambda L2a (un seul paquet, une fonction par export). Les dependances AWS sont creees a la premiere
// invocation; les modules de logique (api.ts, steps*.ts, docs.ts) ne connaissent que les ports et se testent sans reseau.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { costStoreFromDynamo, modelPortFromEnv } from '../../../shared/bedrock.js';
import { dynamoQuotaDb } from '../../../shared/quota.js';
import { ENVS, type Env } from '../../../shared/names.js';
import { log } from '../../../shared/log/index.js';
import { coursApi } from '../cours/cours.js';
import { docsDelete, docsPatch, docsRead, docsReport } from '../docs/docs.js';
import { foldersApi } from '../folders/folders.js';
import { scansList } from '../scans/list.js';
import { scansDelete } from '../scans/delete.js';
import { handler as exportBuildHandler } from '../family/student-export-build.js';
import { handler as meExportHandler } from '../handlers/me-export.js';
import { cropFigures, disabledFigureStore, figuresConfig, s3Figures, sharpCrop } from './figures.js';
import { jobsCancel, jobsConfirm, jobsGet, jobsTranscription, scansCreate } from './api.js';
import { ulid, type Ctx } from './ctx.js';
import { guarded, json } from './http.js';
import { dynamoDb, type PresignedPost, type ScanStore, type Sfn } from './ports.js';
import { awaitConfirm, awaitUpload, expire, failJob, scanCheck, scanStart, transcribe, type WfInput } from './steps.js';
import { reviseCancel } from '../revise/cancel.js';
import { familyReports, reportsApply, reportsGet, reportsProposal, reportsUndo } from '../reportfix/reportfix.js';
import { reviseCreate } from '../revise/create.js';
import { reviseGet } from '../revise/get.js';
import { revCommit, revExtract, revFail, revGenerate, revPrepare } from '../revise/machine.js';
import { extract, finalize, generate, quotaConsume, sectionCost, sectionsPlan } from './steps-doc.js';

const need = (name: string): string => process.env[name] ?? (() => { throw new Error(`variable ${name} absente`); })();

export async function s3Store(bucket: string): Promise<ScanStore> {
  const { S3Client, GetObjectCommand, ListObjectsV2Command, DeleteObjectsCommand, PutObjectCommand } = await import('@aws-sdk/client-s3');
  const { createPresignedPost } = await import('@aws-sdk/s3-presigned-post');
  const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner');
  const s3 = new S3Client({});
  const list = async (prefix: string): Promise<string[]> => {
    const r = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, MaxKeys: 100 }));
    return (r.Contents ?? []).map((o) => o.Key!).filter(Boolean).sort();
  };
  return {
    async presignPost(o): Promise<PresignedPost> {
      // B4: cle EXACTE choisie par le serveur (`eq $key`): un seul objet possible, nom non choisi par le client, 1 octet a `maxBytes`, type fige.
      const p = await createPresignedPost(s3, {
        Bucket: bucket,
        Key: o.firstKey,
        Expires: o.expiresSec,
        Fields: { 'Content-Type': o.contentType },
        Conditions: [['content-length-range', 1, o.maxBytes], ['eq', '$Content-Type', o.contentType]],
      });
      return { url: p.url, fields: { ...p.fields, key: o.firstKey } };
    },
    presignGet: (key, expiresSec) => getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: expiresSec }),
    async head(key, bytes) {
      try {
        const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: `bytes=0-${bytes - 1}` }));
        const total = Number(/\/(\d+)$/.exec(r.ContentRange ?? '')?.[1] ?? r.ContentLength ?? 0);
        return { bytes: await r.Body!.transformToByteArray(), size: total };
      } catch (e) {
        if ((e as { name?: string }).name === 'NoSuchKey') return undefined;
        throw e;
      }
    },
    async getBytes(key) {
      const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      return r.Body!.transformToByteArray();
    },
    async put(key, bytes, contentType) {
      await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: contentType }));
    },
    list,
    async deleteAll(prefix) {
      for (let keys = await list(prefix); keys.length; keys = await list(prefix)) {
        await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true } }));
      }
    },    async deleteKeys(keys) {
      if (keys.length) await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys.slice(0, 1000).map((Key) => ({ Key })), Quiet: true } }));
    },
  };
}

async function sfnPort(arn: string): Promise<Sfn> {
  const { SFNClient, StartExecutionCommand, SendTaskSuccessCommand, SendTaskFailureCommand } = await import('@aws-sdk/client-sfn');
  const c = new SFNClient({});
  const benign = new Set(['ExecutionAlreadyExists', 'TaskDoesNotExist', 'InvalidToken', 'TaskTimedOut']);
  const quiet = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      if (!benign.has((e as { name?: string }).name ?? '')) throw e;
    }
  };
  return {
    start: (name, input) => quiet(c.send(new StartExecutionCommand({ stateMachineArn: arn, name, input: JSON.stringify(input) }))),
    taskSuccess: (t) => quiet(c.send(new SendTaskSuccessCommand({ taskToken: t, output: '{}' }))),
    taskFailure: (t, error) => quiet(c.send(new SendTaskFailureCommand({ taskToken: t, error }))),
  };
}

let cached: Promise<Ctx> | undefined;
function context(): Promise<Ctx> {
  cached ??= (async () => {
    const env = need('QCM_ENV') as Env;
    if (!ENVS.includes(env)) throw new Error('QCM_ENV invalide');
    const client = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });
    const table = need('QCM_TABLE');
    const fig = figuresConfig(process.env); // sans bucket ni FIGURES_ENABLED=true: comportement d'avant R1
    return {
      env,
      db: dynamoDb(client, table),
      quota: dynamoQuotaDb(client, table),
      s3: await s3Store(need('QCM_SCANS_BUCKET')),
      sfn: await sfnPort(need('QCM_STATE_MACHINE_ARN')),
      // Bucket des figures (lot B: variable QCM_FIGURES_BUCKET, parametre SSM data/figuresBucket); `sharp` n'est charge que par l'etape cropFigures.
      figures: fig.bucket ? await s3Figures(fig.bucket, need('QCM_SCANS_BUCKET')) : disabledFigureStore(),
      crop: sharpCrop(),
      cfg: { figuresEnabled: fig.enabled, figureBoxModel: process.env.FIGURE_BOX_MODEL === 'sonnet' ? 'sonnet' : 'haiku', reviseEnabled: process.env.REVISE_ENABLED === 'true', reportfixEnabled: process.env.REPORTFIX_ENABLED === 'true' }, // M1 #90: ferme tant que la variable n'est pas `true`
      models: { haiku: process.env.QCM_MODEL_HAIKU ?? '', sonnet: process.env.QCM_MODEL_SONNET ?? '' },
      port: await modelPortFromEnv(),
      costStore: costStoreFromDynamo(client, table),
      now: () => new Date(),
      newId: () => ulid(),
    } satisfies Ctx;
  })();
  return cached;
}

type Http = (ctx: Ctx, e: APIGatewayProxyEventV2) => Promise<APIGatewayProxyStructuredResultV2>;
/** Enveloppe HTTP: erreurs metier = reponses du contrat; toute autre erreur = 500 generique (rien du contenu n'est renvoye). */
const http = (name: string, h: Http) => async (e: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
  try {
    return await guarded(h)(await context(), e);
  } catch (e) {
    log({ step: name, status: 'error', errorCode: (e as { name?: string })?.name }); // nom de la classe d'erreur seulement
    return json(500, { message: 'Erreur interne' });
  }
};
/** Etape du workflow: l'erreur remonte a Step Functions (Catch -> fail). */
const step = <I, O>(f: (ctx: Ctx, i: I) => Promise<O>) => async (i: I): Promise<O> => {
  try {
    return await f(await context(), i);
  } catch (e) {
    log({ step: process.env.AWS_LAMBDA_FUNCTION_NAME ?? 'step', status: 'error', errorCode: (e as { name?: string })?.name }); // nom de la classe d'erreur seulement, jamais le message ni un contenu
    throw e;
  }
};

export const scansCreateHandler = http('scans-create', scansCreate);
export const jobsGetHandler = http('jobs-get', jobsGet);
export const jobsTranscriptionHandler = http('jobs-transcription', jobsTranscription);
export const jobsConfirmHandler = http('jobs-confirm', jobsConfirm);
export const jobsCancelHandler = http('jobs-cancel', jobsCancel);
export const scansDeleteHandler = http('scans-delete', scansDelete);
export const docsReadHandler = http('docs-read', docsRead);
export const docsDeleteHandler = http('docs-delete', docsDelete);
export const docsReportHandler = http('docs-report', docsReport);
export const scansListHandler = http('scans-list', scansList);
export const docsPatchHandler = http('docs-patch', docsPatch);
export const foldersHandler = http('folders-api', foldersApi);
export const coursHandler = http('cours-api', coursApi);

export const scanStartHandler = step(scanStart);
export const awaitUploadHandler = step((c, i: WfInput & { token: string }) => awaitUpload(c, i));
export const scanCheckHandler = step((c, i: WfInput) => scanCheck(c, i));
export const transcribeHandler = step((c, i: WfInput) => transcribe(c, i));
export const cropFiguresHandler = step((c, i: WfInput) => cropFigures(c, i));
// R1: archive de l'eleve (fonctions `me-export-archive` et `student-export-build`, meme paquet).
export const meExportArchiveHandler = meExportHandler;
export const studentExportBuildHandler = exportBuildHandler;
export const awaitConfirmHandler = step((c, i: WfInput & { token: string }) => awaitConfirm(c, i));
export const expireHandler = step((c, i: WfInput & { phase: 'upload' | 'confirm' }) => expire(c, i));
export const sectionsPlanHandler = step(sectionsPlan);
export const sectionCostHandler = step(sectionCost);
export const finalizeHandler = step(finalize);
export const extractHandler = step((c, i: WfInput) => extract(c, i));
export const quotaConsumeHandler = step((c, i: WfInput & { verify?: { coutCentimes?: number } }) => quotaConsume(c, i));
export const generateHandler = step((c, i: WfInput) => generate(c, i));
export const failHandler = step((c, i: WfInput & { error?: { Error?: string } }) => failJob(c, i));

// M1 #90 (modifier un cours confirme). Routes: `revise-create` (interrupteur REVISE_ENABLED), `revise-get`, `revise-cancel`. Etapes de la machine `revise`.
export const reviseCreateHandler = http('revise-create', reviseCreate);
export const reviseGetHandler = http('revise-get', reviseGet);
export const reviseCancelHandler = http('revise-cancel', reviseCancel);
// #169: le signalement valide corrige ou retire la phrase (parent seul; ferme tant que REPORTFIX_ENABLED n'est pas `true`).
export const familyReportsHandler = http('family-reports', familyReports);
export const reportsGetHandler = http('reports-get', reportsGet);
export const reportsProposalHandler = http('reports-proposal', reportsProposal);
export const reportsApplyHandler = http('reports-apply', reportsApply);
export const reportsUndoHandler = http('reports-undo', reportsUndo);
export const revPrepareHandler = step((c, i: unknown) => revPrepare(c, i));
export const revExtractHandler = step((c, i: unknown) => revExtract(c, i));
export const revGenerateHandler = step((c, i: unknown) => revGenerate(c, i));
export const revCommitHandler = step((c, i: unknown) => revCommit(c, i));
export const revFailHandler = step((c, i: unknown) => revFail(c, i));
