// Creation des questions sur les affirmations validees (V1, Lambda `validated-gen`, role `exo-role`: Haiku seulement).
// Deux appels, comme le second tour de la banque (Q1): `variantes` puis controle a l'aveugle des QCM. La bonne reponse vient du TEXTE de l'affirmation:
// `validGap` exige que le mot masque soit dans l'affirmation, et le controle a l'aveugle rejette tout QCM dont la cle n'est pas retrouvee.
// Toute erreur est absorbee: le lot passe a `echec`, rien n'est publie a moitie, les validations restent.
import { CostBlockedError, JobBudgetExceededError } from '../../../shared/bedrock.js';
import { keys } from '../../../shared/ddb/keys.js';
import { GapItemSchema, QcmItemSchema, questionId } from '../../../shared/items.js';
import { sanitizeLatex } from '../../../shared/latex.js';
import { log } from '../../../shared/log/index.js';
import { validatedGenCapEur } from '../../../shared/names.js';
import { poolCap, type PoolQuestion } from '../../../shared/pool.js';
import { ModelOutputError, modelCaller, parseJson, type ModelDeps } from '../exo/model.js';
import { z } from 'zod';
import type { Deps } from '../lib/deps.js';
import type { Item } from '../lib/store.js';
import { MAX_NN, asPool, dropClose, readVariants, type PoolGap, type PoolQcm } from '../pipeline/pool-gen.js';
import { SYSTEM_JSON, solvePrompt } from '../pipeline/prompts.js';
import { shuffleChoices, validGap, validQcm, type EligibleClaim } from '../pipeline/steps-doc.js';
import { pendingClaims, type GenInput } from './service.js';
import { validatedPrompt } from './prompts.js';

const SolveOut = z.object({ reponses: z.array(z.object({ n: z.number().int(), choix: z.number().int() })).max(40) });

async function finish(deps: Deps, i: GenInput, patch: Record<string, unknown>): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const j = await deps.store.get(keys.validJob(i.sid, i.docId));
    if (!j) return;
    if (await deps.store.commit([{ item: { ...j, ...patch }, when: j.v ?? 'any' }])) return;
  }
  throw new Error('validated-gen: conflit persistant');
}

/** Ecrit les questions a partir de `max(nn)+1` (jamais d'ecrasement), 99 au plus. Renvoie le nombre ecrit. */
async function writeFrom(deps: Deps, docId: string, kind: 'qcm' | 'gap', items: (PoolQcm | PoolGap)[]): Promise<number> {
  const prefix = kind === 'qcm' ? 'QCM#' : 'GAP#';
  let nn = (await deps.store.query(`DOC#${docId}`, prefix)).reduce((m, x) => Math.max(m, Number(x.SK.slice(prefix.length)) || 0), 0) + 1;
  let n = 0;
  for (const it of items) {
    for (; nn <= MAX_NN; nn++) {
      const qid = questionId(docId, kind, nn);
      const item: Item =
        kind === 'qcm'
          ? (() => {
              const q = it as PoolQcm;
              const sh = shuffleChoices(q.choix, q.cle, qid);
              return QcmItemSchema.parse({ ...keys.qcm(docId, nn), questionId: qid, enonce: sanitizeLatex(q.enonce.trim()), choix: sh.choix.map((c) => sanitizeLatex(c)), cle: sh.cle, claimId: q.claimId, viaValidation: true });
            })()
          : GapItemSchema.parse({ ...keys.gap(docId, nn), questionId: qid, phrase: sanitizeLatex((it as PoolGap).phrase.trim()), attendu: (it as PoolGap).attendu.trim(), claimId: it.claimId, viaValidation: true });
      if (await deps.store.commit([{ item, when: 'absent' }])) {
        n++;
        nn++;
        break;
      }
    }
    if (nn > MAX_NN) break;
  }
  return n;
}

/** `prete`, `echec`, ou `ignore` (lot absent ou deja traite, interrupteur ferme). */
export async function generateValidated(deps: Deps & ModelDeps, i: GenInput, enabled: boolean): Promise<'prete' | 'echec' | 'ignore'> {
  if (!enabled) return 'ignore';
  const job = await deps.store.get(keys.validJob(i.sid, i.docId));
  if (!job || job.etat !== 'en_cours') return 'ignore';
  try {
    const doc = await deps.store.get(keys.doc(i.sid, i.docId));
    if (!doc) throw new Error('fiche absente');
    const pending = await pendingClaims(deps, i.sid, i.docId, doc);
    if (pending.length === 0) {
      await finish(deps, i, { etat: 'prete', nbQcm: 0, nbTrous: 0 });
      return 'prete';
    }
    const eligible = new Map<string, EligibleClaim>(pending.map((c) => [c.nn, { id: c.nn, texte: c.texte }]));
    const caller = modelCaller(deps, `valid-${i.docId}`, validatedGenCapEur());
    const cap = poolCap(eligible.size);
    const [qcms, gaps] = await Promise.all([deps.store.query(`DOC#${i.docId}`, 'QCM#'), deps.store.query(`DOC#${i.docId}`, 'GAP#')]);
    // Les questions deja ecrites (et non retirees) comptent comme deja vues: pas de jumelle.
    const kept: PoolQuestion[] = [
      ...qcms.filter((q) => q.retiree !== true).map((q) => asPool.qcm(i.docId, { claimId: String(q.claimId), enonce: String(q.enonce), choix: q.choix as string[], cle: Number(q.cle) }, String(q.questionId))),
      ...gaps.filter((g) => g.retiree !== true).map((g) => asPool.gap(i.docId, { claimId: String(g.claimId), phrase: String(g.phrase), attendu: String(g.attendu) }, String(g.questionId))),
    ];
    const cand = readVariants(await caller.call('haiku', 'valid-variantes', { system: SYSTEM_JSON, prompt: validatedPrompt([...eligible.values()], cap), maxTokens: 6000 }));
    let qcm = dropClose(cand.qcm.filter((q) => validQcm(q, eligible)), (q, k) => asPool.qcm(i.docId, q, `v2q${k}`), kept).slice(0, cap);
    const trous = dropClose(cand.trous.filter((g) => validGap(g, eligible)), (g, k) => asPool.gap(i.docId, g, `v2g${k}`), [...kept, ...qcm.map((q, k) => asPool.qcm(i.docId, q, `v2q${k}`))]).slice(0, cap);
    if (qcm.length) {
      // Controle a l'aveugle: une reponse differente de la cle rejette la question. Controle illisible: aucun QCM non controle n'est publie.
      try {
        const solved = parseJson(await caller.call('haiku', 'valid-controle-qcm', { system: SYSTEM_JSON, prompt: solvePrompt(qcm.map((q, k) => ({ n: k + 1, claim: eligible.get(q.claimId)!.texte, enonce: q.enonce, choix: q.choix }))), maxTokens: 1000 }), SolveOut);
        const answers = new Map(solved.reponses.map((r) => [r.n, r.choix]));
        qcm = qcm.filter((q, k) => answers.get(k + 1) === q.cle);
      } catch (e) {
        if (!(e instanceof ModelOutputError)) throw e;
        qcm = [];
      }
    }
    const nQcm = await writeFrom(deps, i.docId, 'qcm', qcm);
    const nGap = await writeFrom(deps, i.docId, 'gap', trous);
    // Compteur de la fiche (DocSummary.questionCount): questions non retirees, un nombre jamais un contenu.
    for (let attempt = 0; attempt < 3; attempt++) {
      const f = await deps.store.get(keys.doc(i.sid, i.docId));
      if (!f) break;
      const total = [...(await deps.store.query(`DOC#${i.docId}`, 'QCM#')), ...(await deps.store.query(`DOC#${i.docId}`, 'GAP#'))].filter((q) => q.retiree !== true).length;
      if (await deps.store.commit([{ item: { ...f, nbQuestions: Math.min(198, total) }, when: f.v ?? 'any' }])) break;
    }
    // Aucune question produite: echec visible (l'eleve peut reessayer), jamais un « pret » vide.
    if (nQcm + nGap === 0) {
      await finish(deps, i, { etat: 'echec', errorCode: 'aucune_question' });
      return 'echec';
    }
    await finish(deps, i, { etat: 'prete', nbQcm: nQcm, nbTrous: nGap });
    return 'prete';
  } catch (e) {
    const code = e instanceof CostBlockedError || e instanceof JobBudgetExceededError ? 'plafond_cout' : e instanceof Error ? e.name : 'inconnue';
    log({ step: 'validated-gen', status: 'error', errorCode: code }); // jamais le texte
    await finish(deps, i, { etat: 'echec', errorCode: code });
    return 'echec';
  }
}
