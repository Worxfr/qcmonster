// #109: « droits declares = droits reels » pour `pipeline-role` et `pipeline-trigger-role` (shared/pipeline-access.ts, meme methode que M1 7.3).
// Chaque etape de la machine est exercee avec l'enregistreur d'acces (access-spy.ts) sur ses chemins: succes complet, echec apres chaque stade (extraction, consommation du quota,
// generation), expiration, rejeu, et les deux etapes de la modification d'un cours qui tournent sous `pipeline-role`. Ce qui est observe doit etre EXACTEMENT ce qui est declare:
// un acces non declare casserait en production (AccessDenied), un droit declare et jamais utilise reste ouvert pour rien. L'autre sens (declare = accorde au role synthetise, rien d'autre)
// est dans infra/test/pipeline-roles.test.ts. Limite: un chemin sans scenario ici n'est pas vu (ajout de pages interrompu: meme partitions que la fin d'un scan, relu dans append.ts).
import { describe, expect, it } from 'vitest';
import { keys } from '../../../shared/ddb/keys.js';
import { PIPELINE_ACCESS, type PipelineAccess, type PipelineRole } from '../../../shared/pipeline-access.js';
import { revExtract, revGenerate, revPrepare } from '../revise/machine.js';
import { bodyOf, correction, COURS, create, fakeVerify as reviseVerify, setup as reviseSetup } from '../revise/testkit.js';
import { spyCtx } from './access-spy.js';
import * as api from './api.js';
import { cropFigures } from './figures.js';
import { guarded } from './http.js';
import { scansPrefix } from './job.js';
import { awaitConfirm, awaitUpload, expire, failJob, scanCheck, scanStart, transcribe } from './steps.js';
import { extract, finalize, generate, quotaConsume, sectionCost, sectionsPlan } from './steps-doc.js';
import { event, goodScript, JPEG, makeCtx } from './testkit.js';

const scansCreate = guarded(api.scansCreate);
const jobsConfirm = guarded(api.jobsConfirm);
type K = Awaited<ReturnType<typeof makeCtx>>;
type Spies = { proc: K['ctx']; trig: K['ctx'] };

/** Un scan cree par l'API (hors enregistreur), puis le fichier recu: `scanStart` tourne sous `pipeline-trigger-role`. */
async function uploaded(k: K, s: Spies) {
  const r = await scansCreate(k.ctx, event({ body: { pages: 1, contentType: 'image/jpeg' } }));
  const i = { jobId: JSON.parse(r.body ?? '{}').jobId as string, sid: 's1' };
  const key = `${scansPrefix('s1', i.jobId)}0`;
  k.s3.objects.set(key, JPEG);
  await scanStart(s.trig, { detail: { object: { key } } });
  return i;
}
/** Jusqu'a la confirmation (faite par l'API, hors enregistreur: `jobs-confirm` a son propre test, m1-access.test.ts). */
async function confirmed(k: K, s: Spies) {
  const i = await uploaded(k, s);
  await awaitUpload(s.proc, { ...i, token: 'tok-up' });
  await scanCheck(s.proc, i);
  await transcribe(s.proc, i);
  await cropFigures(s.proc, i);
  await awaitConfirm(s.proc, { ...i, token: 'tok-conf' });
  expect((await jobsConfirm(k.ctx, event({ params: { jobId: i.jobId }, body: { corrections: [] } }))).statusCode).toBe(200);
  return i;
}
/** Faux `verify-run` (autre role): un verdict par affirmation. */
async function verdicts(k: K, docId: string) {
  for (const c of await k.db.query(`DOC#${docId}`, 'CLAIM#')) await k.db.put({ ...keys.verdict(docId, Number(c.SK.slice(6))), statut: 'verifiee', secondeLecture: false, sources: [], coutMicros: 1000 });
}
const fresh = async (logs: Record<PipelineRole, Set<string>>) => {
  const k = await makeCtx(goodScript());
  return { k, s: { proc: spyCtx(k.ctx, logs.pipeline), trig: spyCtx(k.ctx, logs.trigger) } };
};

/** `<verbe> <partition>` -> acces par verbe. */
function accessOf(log: Set<string>): PipelineAccess {
  const out: PipelineAccess = { get: [], query: [], put: [], update: [], batch: [] };
  for (const l of [...log].sort()) {
    const [verb, part] = l.split(' ');
    if (verb in out) out[verb as keyof PipelineAccess].push(part as never);
  }
  return out;
}
const sorted = (a: PipelineAccess): PipelineAccess => ({ get: [...a.get].sort(), query: [...a.query].sort(), put: [...a.put].sort(), update: [...a.update].sort(), batch: [...a.batch].sort() });

describe('#109: acces declares = acces reels des roles du pipeline', () => {
  it('toutes les etapes: succes, echecs, expirations, modification de cours', async () => {
    const logs: Record<PipelineRole, Set<string>> = { pipeline: new Set(), trigger: new Set() };

    // 1. succes complet puis fin deja decidee (rejeu de `fail`).
    const a = await fresh(logs);
    const i = await confirmed(a.k, a.s);
    const { indices } = await sectionsPlan(a.s.proc, i);
    for (const index of indices) {
      const ex = await extract(a.s.proc, { ...i, index });
      await verdicts(a.k, ex.docId!);
      await sectionCost(a.s.proc, { ...i, docId: ex.docId! });
    }
    await quotaConsume(a.s.proc, i);
    for (const index of indices) await generate(a.s.proc, { ...i, index });
    await finalize(a.s.proc, i);
    await failJob(a.s.proc, { ...i, error: { Error: 'x' } });

    // 2. echec apres chaque stade: extraction, consommation du quota, generation (fiches et cours a supprimer, pages a rendre).
    for (const stop of ['extract', 'quota', 'generate'] as const) {
      const b = await fresh(logs);
      const j = await confirmed(b.k, b.s);
      const plan = await sectionsPlan(b.s.proc, j);
      const ex = await extract(b.s.proc, { ...j, index: plan.indices[0] });
      await verdicts(b.k, ex.docId!);
      if (stop !== 'extract') { await sectionCost(b.s.proc, { ...j, docId: ex.docId! }); await quotaConsume(b.s.proc, j); }
      if (stop === 'generate') await generate(b.s.proc, { ...j, index: plan.indices[0] });
      await failJob(b.s.proc, { ...j, error: { Error: 'x' } });
      await failJob(b.s.proc, { ...j, error: { Error: 'x' } }); // rejeu
    }

    // 3. expirations (envoi, confirmation) et echec avant la lecture.
    const c = await fresh(logs);
    const e = await uploaded(c.k, c.s);
    await awaitUpload(c.s.proc, { ...e, token: 'tok' });
    await expire(c.s.proc, { ...e, phase: 'upload' });
    await failJob(c.s.proc, e);
    const d = await fresh(logs);
    const f = await confirmed(d.k, d.s);
    await expire(d.s.proc, { ...f, phase: 'confirm' });

    // 4. modification d'un cours: `rev-extract` et `rev-generate` tournent sous `pipeline-role`.
    const r = await reviseSetup();
    const spy = spyCtx(r.ctx, logs.pipeline);
    const b = bodyOf(await create(r.ctx, correction));
    const ids = { revisionId: b.revisionId, sid: 's1', fid: 'f1', coursId: COURS };
    await revPrepare(r.ctx, ids);
    const ex = await revExtract(spy, { ...ids, index: 0 });
    await reviseVerify(r.ctx, ex.docId);
    await revGenerate(spy, { ...ids, index: 0 });

    for (const role of ['pipeline', 'trigger'] as const) {
      const observed = sorted(accessOf(logs[role]));
      const declared = sorted(PIPELINE_ACCESS[role]);
      expect(observed, `${role}: acces observes (gauche) et declares dans shared/pipeline-access.ts (droite)`).toEqual(declared);
    }
  });
});
