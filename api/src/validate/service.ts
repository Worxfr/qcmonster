// V1 (docs/VALIDATED-design.md): valider le contenu non verifie, annuler, et lancer la creation des questions.
// Un seul ecrivain de `VALID#`, `VJOB#` (etat) et `VDAY#` (compteur de lots). Le verdict (`VERDICT#`) n'est jamais lu pour etre modifie.
import { keys } from '../../../shared/ddb/keys.js';
import { retiredClaims } from '../../../shared/items.js';
import { limitsOff } from '../../../shared/limits.js';
import {
  VALIDATION_JOB_STALE_MS, VALIDATION_LOTS_PER_DOC_PER_DAY, VALIDATION_LOTS_PER_STUDENT_PER_DAY, VALIDATION_MAX_CLAIMS, effectiveStatus,
  type ClaimStatus, type QuestionJobState,
} from '../../../shared/validated.js';
import { activeStudent } from '../game/access.js';
import { parisDate } from '../game/time.js';
import type { Deps } from '../lib/deps.js';
import { HttpError, badRequest, notFound, requireStudent, type Auth, type StudentCtx } from '../lib/http.js';
import type { Item } from '../lib/store.js';
import { ttlIn } from '../exo/play.js';
import { claimHash } from './hash.js';

/** Validation RESERVEE A L'ELEVE (decision du proprietaire, 2026-12-16): le parent ne lit ni le texte des cours ni les affirmations (AIPD point ouvert P16). */
export type Caller = { role: 'eleve' } & StudentCtx;

/** Eleve d'apres le jeton; tout autre compte (parent, sans groupe, les deux groupes) est refuse (403). */
export const callerOf = (a: Auth): Caller => ({ role: 'eleve', ...requireStudent(a) });

export interface GenInput {
  sid: string;
  fid: string;
  docId: string;
}
export interface ValidatedInvoker {
  /** Invocation asynchrone de `validated-gen`. */
  invoke(input: GenInput): Promise<void>;
}

export interface ValidateDeps extends Deps {
  /** `VALIDATION_ENABLED`: ferme par defaut, y compris en dev. Ferme: toute route repond 404 sans lire la table. */
  validationEnabled: boolean;
}

const DAY_TTL_S = 2 * 86_400;

export interface DocClaim {
  nn: string;
  texte: string;
  status: ClaimStatus;
}

/** Fiche DE L'ELEVE (404 uniforme sinon): `sid` et en-tete. */
export async function findDoc(deps: Deps, c: Caller, docId: string): Promise<{ sid: string; doc: Item }> {
  await activeStudent(deps, c);
  const doc = await deps.store.get(keys.doc(c.studentId, docId));
  if (!doc) throw notFound();
  return { sid: c.studentId, doc };
}

/** Affirmations vivantes (non retirees) de la fiche avec leur statut de verdict. */
export async function loadClaims(deps: Deps, docId: string, doc: Item): Promise<DocClaim[]> {
  const part = await deps.store.query(`DOC#${docId}`);
  const gone = retiredClaims(doc);
  const verdicts = new Map(part.filter((x) => x.SK.startsWith('VERDICT#')).map((x) => [x.SK.slice('VERDICT#'.length), x]));
  return part
    .filter((x) => x.SK.startsWith('CLAIM#') && !gone.has(Number(x.SK.slice('CLAIM#'.length))))
    .map((cl) => {
      const nn = cl.SK.slice('CLAIM#'.length);
      const s = verdicts.get(nn)?.statut;
      const status: ClaimStatus = s === 'verifiee' || s === 'erreur' || s === 'non_verifiable' || s === 'non_factuelle' ? s : cl.type === 'non_factuelle' ? 'non_factuelle' : 'non_verifiable';
      return { nn, texte: String(cl.texte), status };
    })
    .sort((a, b) => a.nn.localeCompare(b.nn));
}

/** Validations de la fiche dont l'empreinte correspond encore au texte: `nn` -> trace. */
export function activeValidations(valids: Item[], claims: DocClaim[]): Map<string, Item> {
  const out = new Map<string, Item>();
  for (const v of valids) {
    const nn = String(v.SK).slice(-2);
    const cl = claims.find((x) => x.nn === nn);
    if (cl && effectiveStatus(cl.status, { hashOk: v.texteHash === claimHash(cl.texte) }) === 'validee') out.set(nn, v);
  }
  return out;
}

/** Compteur de la fiche (`DocSummary.validatedCount`, un nombre jamais un contenu, visible aussi du parent): validations actives. */
async function syncCount(deps: Deps, sid: string, docId: string, doc: Item, claims: DocClaim[]): Promise<void> {
  const n = activeValidations(await validationsOf(deps, sid, docId), claims).size;
  for (let attempt = 0; attempt < 3; attempt++) {
    const f = await deps.store.get(keys.doc(sid, docId));
    if (!f || f.nbValidees === n) return;
    if (await deps.store.commit([{ item: { ...f, nbValidees: n }, when: f.v ?? 'any' }])) return;
  }
  void doc;
}

export const validationsOf = (deps: Deps, sid: string, docId: string): Promise<Item[]> => deps.store.query(`STUDENT#${sid}`, `VALID#${docId}:`);

export const jobView = (job: Item | undefined, now: number): { questionJob?: QuestionJobState; questionJobError?: string } => {
  if (!job) return {};
  const e = job.etat as QuestionJobState;
  const state: QuestionJobState = e === 'en_cours' && now - Number(job.startedAt ?? 0) > VALIDATION_JOB_STALE_MS ? 'echec' : e;
  return { questionJob: state, ...(state === 'echec' && typeof job.errorCode === 'string' ? { questionJobError: job.errorCode } : {}) };
};

const closed = (deps: ValidateDeps): void => {
  if (!deps.validationEnabled) throw notFound();
};
const err = (status: number, code: HttpError['code'], message: string) => new HttpError(status, code, message);

export type Skip = { claimId: string; reason: 'inconnue' | 'deja_verifiee' | 'non_factuelle' | 'contredite' | 'deja_validee' };
export interface Target {
  claimIds?: string[];
  all?: boolean;
}
/** Corps `{ claimIds }` ou `{ all: true }` (l'un ou l'autre, jamais vide). */
export function parseTarget(body: unknown): Target {
  const o = (body ?? {}) as Record<string, unknown>;
  if (o.all === true && o.claimIds === undefined) return { all: true };
  if (Array.isArray(o.claimIds) && o.all === undefined && o.claimIds.length >= 1 && o.claimIds.length <= VALIDATION_MAX_CLAIMS && o.claimIds.every((x) => typeof x === 'string' && /^[0-9]{2}$/.test(x))) return { claimIds: [...new Set(o.claimIds as string[])] };
  throw badRequest();
}

/** PUT /docs/{docId}/claims/validation */
export async function putValidation(deps: ValidateDeps, c: Caller, docId: string, target: Target, invoker: ValidatedInvoker): Promise<{ validated: number; skipped: Skip[]; questions: QuestionJobState | 'aucune' }> {
  closed(deps);
  const { sid, doc } = await findDoc(deps, c, docId);
  const claims = await loadClaims(deps, docId, doc);
  const known = new Map(claims.map((x) => [x.nn, x]));
  const ids = target.all ? claims.filter((x) => x.status === 'non_verifiable').map((x) => x.nn) : (target.claimIds as string[]);
  const have = activeValidations(await validationsOf(deps, sid, docId), claims);
  const skipped: Skip[] = [];
  const writes: { nn: string }[] = [];
  for (const nn of ids) {
    const cl = known.get(nn);
    if (!cl) skipped.push({ claimId: nn, reason: 'inconnue' });
    else if (cl.status === 'erreur') skipped.push({ claimId: nn, reason: 'contredite' });
    else if (cl.status === 'verifiee') skipped.push({ claimId: nn, reason: 'deja_verifiee' });
    else if (cl.status === 'non_factuelle') skipped.push({ claimId: nn, reason: 'non_factuelle' });
    else if (have.has(nn)) skipped.push({ claimId: nn, reason: 'deja_validee' });
    else writes.push({ nn });
  }
  if (writes.length === 0) {
    if (!target.all && skipped.some((s) => s.reason === 'contredite')) throw err(409, 'affirmation_contredite', 'Des sources contredisent cette affirmation: elle ne peut pas être validée');
    if (skipped.every((s) => s.reason === 'deja_validee') && skipped.length > 0) return { validated: 0, skipped, questions: jobView(await deps.store.get(keys.validJob(sid, docId)), deps.now().getTime()).questionJob ?? 'aucune' };
    throw err(409, 'rien_a_valider', 'Rien à valider');
  }
  const le = deps.now().toISOString();
  const item = (nn: string) => ({ ...keys.valid(sid, docId, Number(nn)), docId, nn: Number(nn), le, texteHash: claimHash((known.get(nn) as DocClaim).texte) });
  // `absent`: une trace existante n'est jamais ecrasee (la premiere gagne). Un conflit (deux appareils) se rattrape trace par trace.
  if (!(await deps.store.commit(writes.map(({ nn }) => ({ item: item(nn), when: 'absent' as const }))))) {
    for (const { nn } of writes) await deps.store.commit([{ item: item(nn), when: 'absent' }]);
  }
  await syncCount(deps, sid, docId, doc, claims);
  // « Tout valider »: les questions sont creees dans la foulee (un seul lot). Un refus de plafond ne defait pas la validation.
  let questions: QuestionJobState | 'aucune' = jobView(await deps.store.get(keys.validJob(sid, docId)), deps.now().getTime()).questionJob ?? 'aucune';
  if (target.all) {
    try {
      questions = (await requestQuestions(deps, c, docId, invoker)).questionJob;
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
    }
  }
  return { validated: writes.length, skipped, questions };
}

/** DELETE /docs/{docId}/claims/validation: efface la trace. Les questions restent mais ne sont plus tirees (voir `loadDoc`). */
export async function deleteValidation(deps: ValidateDeps, c: Caller, docId: string, target: Target): Promise<{ removed: number }> {
  closed(deps);
  const { sid, doc } = await findDoc(deps, c, docId);
  const valids = await validationsOf(deps, sid, docId);
  const wanted = target.all ? valids : valids.filter((v) => (target.claimIds as string[]).includes(String(v.SK).slice(-2)));
  for (const v of wanted) await deps.store.remove({ PK: v.PK, SK: v.SK });
  await syncCount(deps, sid, docId, doc, await loadClaims(deps, docId, doc));
  return { removed: wanted.length };
}

/** Affirmations validees qui n'ont pas encore de question nee d'une validation. */
export async function pendingClaims(deps: Deps, sid: string, docId: string, doc: Item): Promise<DocClaim[]> {
  const claims = await loadClaims(deps, docId, doc);
  const have = activeValidations(await validationsOf(deps, sid, docId), claims);
  const [qcms, gaps] = await Promise.all([deps.store.query(`DOC#${docId}`, 'QCM#'), deps.store.query(`DOC#${docId}`, 'GAP#')]);
  const done = new Set([...qcms, ...gaps].filter((q) => q.viaValidation === true).map((q) => String(q.claimId)));
  return claims.filter((x) => have.has(x.nn) && !done.has(x.nn));
}

/** POST /docs/{docId}/validated-questions: un lot, en asynchrone. 202. */
export async function requestQuestions(deps: ValidateDeps, c: Caller, docId: string, invoker: ValidatedInvoker): Promise<{ questionJob: QuestionJobState }> {
  closed(deps);
  const { sid, doc } = await findDoc(deps, c, docId);
  const fid = c.familyId;
  if ((await pendingClaims(deps, sid, docId, doc)).length === 0) throw err(409, 'rien_a_valider', 'Aucune affirmation validée sans question');
  for (let attempt = 0; attempt < 3; attempt++) {
    const now = deps.now().getTime();
    const day = parisDate(deps.now());
    const [job, dayIt] = await Promise.all([deps.store.get(keys.validJob(sid, docId)), deps.store.get(keys.validDay(sid, day))]);
    if (job && jobView(job, now).questionJob === 'en_cours') throw err(409, 'deja_en_cours', 'Des questions sont déjà en préparation');
    const docs = (dayIt?.docs ?? {}) as Record<string, number>;
    if (!limitsOff(deps.env) && (Number(docs[docId] ?? 0) >= VALIDATION_LOTS_PER_DOC_PER_DAY || Number(dayIt?.n ?? 0) >= VALIDATION_LOTS_PER_STUDENT_PER_DAY)) {
      throw err(429, 'plafond_validation', "Tu as déjà demandé assez de questions aujourd'hui, reviens demain");
    }
    const ok = await deps.store.commit([
      { item: { ...keys.validJob(sid, docId), etat: 'en_cours', startedAt: now, docId }, when: job ? (job.v ?? 'any') : 'absent' },
      { item: { ...keys.validDay(sid, day), n: Number(dayIt?.n ?? 0) + 1, docs: { ...docs, [docId]: Number(docs[docId] ?? 0) + 1 }, ttl: ttlIn(deps, DAY_TTL_S) }, when: dayIt ? (dayIt.v ?? 'any') : 'absent' },
    ]);
    if (!ok) continue;
    try {
      await invoker.invoke({ sid, fid, docId });
    } catch {
      const j = await deps.store.get(keys.validJob(sid, docId));
      if (j) await deps.store.commit([{ item: { ...j, etat: 'echec', errorCode: 'invocation' }, when: j.v ?? 'any' }]);
      return { questionJob: 'echec' };
    }
    return { questionJob: 'en_cours' };
  }
  throw err(409, 'etat_invalide', 'Réessaie');
}
