// Contexte d'execution des handlers L2a: dependances injectees (AWS en production, memoire en test).
import { randomBytes } from 'node:crypto';
import { invokeModel, type CostStore, type ModelPort } from '../../../shared/bedrock.js';
import { toMicros } from '../../../shared/cost.js';
import { keys } from '../../../shared/ddb/keys.js';
import { jobCapEur, revisionCapEur, type Env } from '../../../shared/names.js';
import type { QuotaDb } from '../../../shared/quota.js';
import type { CropPort, Db, FigureStore, Item, ScanStore, Sfn } from './ports.js';

export interface Ctx {
  env: Env;
  db: Db;
  quota: QuotaDb;
  s3: ScanStore;
  sfn: Sfn;
  /** Figures conservees (R1) et rognage des recadrages. */
  figures: FigureStore;
  crop: CropPort;
  /** Interrupteurs d'exploitation (R1, 3.4 et 3.5): `FIGURES_ENABLED` (defaut vrai), `FIGURE_BOX_MODEL` (defaut haiku). */
  cfg?: { figuresEnabled?: boolean; figureBoxModel?: 'haiku' | 'sonnet'; /** M1 #90: interrupteur de la route de creation d'une modification (variable REVISE_ENABLED, ferme par defaut). */ reviseEnabled?: boolean; /** #169: interrupteur du signalement qui corrige ou retire une phrase (REPORTFIX_ENABLED, ferme par defaut). */ reportfixEnabled?: boolean };
  /** ARN des profils d'application (SSM /qcm/<env>/models/*, injectes par CDK). */
  models: { haiku: string; sonnet: string };
  port: ModelPort;
  costStore: CostStore;
  now: () => Date;
  newId: () => string;
}

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** Identifiant de 26 caracteres, trie par date (ULID). */
export function ulid(now = Date.now()): string {
  let t = now;
  let time = '';
  for (let i = 0; i < 10; i++) {
    time = CROCKFORD[t % 32] + time;
    t = Math.floor(t / 32);
  }
  const rnd = randomBytes(16);
  let r = '';
  for (let i = 0; i < 16; i++) r += CROCKFORD[rnd[i] % 32];
  return time + r;
}

export const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const DAY_S = 86_400;
export const ttlIn = (ctx: Ctx, seconds: number): number => Math.floor(ctx.now().getTime() / 1000) + seconds;
export const iso = (ctx: Ctx): string => ctx.now().toISOString();

/** Jour au format aaaa-mm-jj, fuseau Europe/Paris. */
export function dayParis(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export async function mapLimit<T, R>(items: T[], limit: number, f: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await f(items[i], i);
      }
    }),
  );
  return out;
}

/** Plafond de cout d'un job (euros): 0,10 pour une modification de cours (`kind: revision`), sinon proportionnel aux pages (jamais moins de 0,25). */
export const capEurOf = (job?: Record<string, unknown> | undefined): number => (job?.kind === 'revision' ? revisionCapEur() : jobCapEur((job?.pages as number | undefined) ?? 1));

export const jobKey = (sid: string, jobId: string) => keys.job(sid, jobId);

export const centsFromMicros = (micros: number): number => Math.ceil(micros / 10_000);

/**
 * Appel de modele pour un job: depense deja faite lue dans le Job (`coutMicros`), garde de cout et plafond du job geres par
 * shared/bedrock.ts, cout ajoute au Job des la reponse (ADD atomique). Aucun texte n'est journalise.
 */
export async function callModel(
  ctx: Ctx,
  job: { sid: string; jobId: string },
  step: string,
  model: 'haiku' | 'sonnet',
  req: { system?: string; prompt: string; maxTokens: number; images?: { format: 'jpeg' | 'png'; bytes: Uint8Array }[] },
  retryDelaysMs?: number[],
): Promise<string> {
  // shortcut: la depense est lue avant l'appel; avec la concurrence de 3 transcriptions, les 3 lisent la meme valeur et le plafond du job
  // peut etre depasse d'au plus 3 appels de transcription (quelques centimes). A resserrer si la concurrence monte (reservation avant appel).
  const cur = await ctx.db.get(jobKey(job.sid, job.jobId));
  const spentEur = ((cur?.coutMicros as number | undefined) ?? 0) / 1_000_000;
  const r = await invokeModel({
    model: model === 'haiku' ? 'haiku-5.5' : 'sonnet-5.5',
    jobId: job.jobId,
    step,
    request: { modelArn: ctx.models[model], ...req },
    store: ctx.costStore,
    port: ctx.port,
    jobSpentEur: spentEur,
    jobCapEur: capEurOf(cur), // proportionnel aux pages du job: max(0,25 ; 0,15 x pages); 0,10 pour une modification de cours
    retryDelaysMs,
  });
  await ctx.db.update(jobKey(job.sid, job.jobId), { add: { coutMicros: toMicros(r.costEur) } });
  return r.text;
}

export type { Item };
