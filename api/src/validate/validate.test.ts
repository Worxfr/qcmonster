// V1 (docs/VALIDATED-design.md): valider le contenu non verifie, annuler, creer les questions, tirage, points. Faux modele, aucun reseau, aucun appel Bedrock.
import { describe, expect, it } from 'vitest';
import type { CostStore, ModelPort } from '../../../shared/bedrock.js';
import { keys } from '../../../shared/ddb/keys.js';
import { effectiveStatus } from '../../../shared/validated.js';
import { shareableReason } from '../../../shared/share-rules.js';
import { postAnswer } from '../game/answers.js';
import { getSession } from '../game/session.js';
import { HttpError } from '../lib/http.js';
import { FID, SID, parentCtx, seed, studentCtx, testDeps, type TestEnv } from '../lib/testkit.js';
import { generateValidated } from './gen.js';
import { claimHash } from './hash.js';
import { callerOf, deleteValidation, putValidation, requestQuestions, type Caller, type ValidatedInvoker } from './service.js';

process.env.QCM_ENV = 'dev';
const eleve: Caller = { role: 'eleve', ...studentCtx };
const other: Caller = { role: 'eleve', sub: 'sub-stu9', studentId: 'stu9', familyId: 'autre' };
const rejects = async (p: Promise<unknown>, status: number, code?: string) => {
  const e = await p.then(() => undefined, (x: unknown) => x);
  expect(e).toBeInstanceOf(HttpError);
  expect((e as HttpError).status).toBe(status);
  if (code) expect((e as HttpError).code).toBe(code);
};
const invoker = (): ValidatedInvoker & { calls: unknown[]; fail: { on: boolean } } => {
  const calls: unknown[] = [];
  const fail = { on: false };
  return { calls, fail, async invoke(i) { if (fail.on) throw new Error('x'); calls.push(i); } };
};
const open = (t: TestEnv, validationEnabled = true) => ({ ...t.deps, validationEnabled });

// Fiche: 01 verifiee, 02 non verifiable, 03 non verifiable, 04 erreur, 05 non factuelle. Aucune question au depart.
async function world(env: 'dev' | 'prod' = 'prod') {
  const t = testDeps({ env });
  await seed(t, { nQcm: 0, docId: 'doc1' });
  const put = (item: Record<string, unknown> & { PK: string; SK: string }) => t.store.commit([{ item, when: 'any' }]);
  const rows: [number, string, string, string | undefined][] = [
    [1, 'La Terre tourne autour du Soleil.', 'factuelle', 'verifiee'],
    [2, "La photosynthèse produit du dioxygène grâce à la lumière.", 'factuelle', 'non_verifiable'],
    [3, 'Pour tout a > 0, $g(a) = 1/(2\\sqrt{a})$.', 'factuelle', 'non_verifiable'],
    [4, 'Le Soleil tourne autour de la Terre.', 'factuelle', 'erreur'],
    [5, 'Relis bien la consigne.', 'non_factuelle', undefined],
  ];
  for (const [i, texte, type, st] of rows) {
    await put({ ...keys.claim('doc1', i), texte, origine: { page: 1, phraseId: `p1-s${i}`, extrait: texte }, type, aRisque: false });
    if (st) await put({ ...keys.verdict('doc1', i), statut: st, secondeLecture: false, sources: [] });
  }
  return t;
}
const valids = (t: TestEnv) => t.store.query(`STUDENT#${SID}`, 'VALID#doc1:');

describe('V1: statut effectif', () => {
  it('seul un non verifiable a l\'empreinte correcte devient valide; jamais verifie', () => {
    expect(effectiveStatus('non_verifiable', { hashOk: true })).toBe('validee');
    expect(effectiveStatus('non_verifiable', { hashOk: false })).toBe('non_verifiable');
    expect(effectiveStatus('non_verifiable', undefined)).toBe('non_verifiable');
    for (const s of ['verifiee', 'erreur', 'non_factuelle'] as const) expect(effectiveStatus(s, { hashOk: true })).toBe(s);
  });
});

describe('V1: valider et annuler', () => {
  it('interrupteur ferme: 404 partout, rien n\'est lu ni ecrit', async () => {
    const t = await world();
    const inv = invoker();
    await rejects(putValidation(open(t, false), eleve, 'doc1', { claimIds: ['02'] }, inv), 404);
    await rejects(deleteValidation(open(t, false), eleve, 'doc1', { all: true }), 404);
    await rejects(requestQuestions(open(t, false), eleve, 'doc1', inv), 404);
    expect(await valids(t)).toHaveLength(0);
  });

  it('l\'eleve valide: trace (qui, quand, empreinte), verdict inchange', async () => {
    const t = await world();
    const r = await putValidation(open(t), eleve, 'doc1', { claimIds: ['02'] }, invoker());
    expect(r).toMatchObject({ validated: 1, skipped: [], questions: 'aucune' });
    const [v] = await valids(t);
    expect(v).toMatchObject({ le: t.clk.now().toISOString(), texteHash: claimHash("La photosynthèse produit du dioxygène grâce à la lumière.") });
    expect((await t.store.get(keys.verdict('doc1', 2)))?.statut).toBe('non_verifiable'); // jamais « verifiee »
  });

  it('une formule se valide comme une autre affirmation', async () => {
    const t = await world();
    expect((await putValidation(open(t), eleve, 'doc1', { claimIds: ['03'] }, invoker())).validated).toBe(1);
  });

  it('la validation est reservee a l\'eleve: un parent recoit 403 (jeton), aucune trace ecrite', async () => {
    const t = await world();
    const parentAuth = { sub: parentCtx.sub, username: parentCtx.username, role: 'parent' as const, familyId: FID };
    expect(() => callerOf(parentAuth)).toThrow(HttpError);
    try {
      callerOf(parentAuth);
    } catch (e) {
      expect(e).toMatchObject({ status: 403 });
    }
    expect(() => callerOf({ sub: 'x', username: 'x', familyId: FID })).toThrow(HttpError); // sans groupe
    expect(await valids(t)).toHaveLength(0);
  });

  it('deux validations de la meme phrase: la premiere trace gagne, la seconde est ignoree sans erreur', async () => {
    const t = await world();
    await putValidation(open(t), eleve, 'doc1', { claimIds: ['02'] }, invoker());
    const first = (await valids(t))[0]!.le;
    t.clk.advance(60_000);
    const r = await putValidation(open(t), eleve, 'doc1', { claimIds: ['02'] }, invoker());
    expect(r).toMatchObject({ validated: 0, skipped: [{ claimId: '02', reason: 'deja_validee' }] });
    expect((await valids(t))[0]!.le).toBe(first);
  });

  it('le compteur de la fiche (nombre seul, visible du parent) suit les validations', async () => {
    const t = await world();
    await putValidation(open(t), eleve, 'doc1', { claimIds: ['02', '03'] }, invoker());
    expect((await t.store.get(keys.doc(SID, 'doc1')))?.nbValidees).toBe(2);
    await deleteValidation(open(t), eleve, 'doc1', { claimIds: ['02'] });
    expect((await t.store.get(keys.doc(SID, 'doc1')))?.nbValidees).toBe(1);
  });

  it('une erreur contredite par les sources n\'est jamais validable (409), ni une verifiee, ni une non factuelle', async () => {
    const t = await world();
    await rejects(putValidation(open(t), eleve, 'doc1', { claimIds: ['04'] }, invoker()), 409, 'affirmation_contredite');
    await rejects(putValidation(open(t), eleve, 'doc1', { claimIds: ['01'] }, invoker()), 409, 'rien_a_valider');
    await rejects(putValidation(open(t), eleve, 'doc1', { claimIds: ['05'] }, invoker()), 409, 'rien_a_valider');
    expect(await valids(t)).toHaveLength(0);
  });

  it('« tout valider »: valide les non verifiables seulement, puis lance UN lot', async () => {
    const t = await world();
    const inv = invoker();
    const r = await putValidation(open(t), eleve, 'doc1', { all: true }, inv);
    expect(r).toMatchObject({ validated: 2, questions: 'en_cours' });
    expect((await valids(t)).map((v) => v.SK).sort()).toEqual(['VALID#doc1:02', 'VALID#doc1:03']);
    expect(inv.calls).toEqual([{ sid: SID, fid: FID, docId: 'doc1' }]);
  });

  it('fiche d\'une autre famille: 403 (eleve inconnu), fiche inconnue: 404; corps invalide: 400', async () => {
    const t = await world();
    await rejects(putValidation(open(t), other, 'doc1', { claimIds: ['02'] }, invoker()), 403);
    await rejects(putValidation(open(t), eleve, 'doc-inconnu', { claimIds: ['02'] }, invoker()), 404);
    const { parseTarget } = await import('./service.js');
    for (const bad of [{}, { claimIds: [] }, { claimIds: ['2'] }, { all: false }, { all: true, claimIds: ['02'] }, null, 'x']) expect(() => parseTarget(bad), JSON.stringify(bad)).toThrow();
  });

  it('annuler: efface la trace', async () => {
    const t = await world();
    await putValidation(open(t), eleve, 'doc1', { claimIds: ['02', '03'] }, invoker());
    expect(await deleteValidation(open(t), eleve, 'doc1', { claimIds: ['02'] })).toEqual({ removed: 1 });
    expect((await valids(t)).map((v) => v.SK)).toEqual(['VALID#doc1:03']);
    expect(await deleteValidation(open(t), eleve, 'doc1', { all: true })).toEqual({ removed: 1 });
    expect(await valids(t)).toHaveLength(0);
  });

  it('une empreinte qui ne correspond plus ne valide plus', async () => {
    const t = await world();
    await putValidation(open(t), eleve, 'doc1', { claimIds: ['02'] }, invoker());
    const [v] = await valids(t);
    await t.store.commit([{ item: { ...v, texteHash: 'autre' }, when: 'any' }]);
    const { pendingClaims } = await import('./service.js');
    expect(await pendingClaims(t.deps, SID, 'doc1', (await t.store.get(keys.doc(SID, 'doc1')))!)).toEqual([]);
  });
});

describe('V1: lot de questions', () => {
  it('rien a creer: 409; un lot en cours: 409; invocation impossible: echec sans lot bloque', async () => {
    const t = await world();
    const inv = invoker();
    await rejects(requestQuestions(open(t), eleve, 'doc1', inv), 409, 'rien_a_valider');
    await putValidation(open(t), eleve, 'doc1', { claimIds: ['02'] }, inv);
    expect(await requestQuestions(open(t), eleve, 'doc1', inv)).toEqual({ questionJob: 'en_cours' });
    await rejects(requestQuestions(open(t), eleve, 'doc1', inv), 409, 'deja_en_cours');
    t.clk.advance(5 * 60_000); // le lot est lu comme echoue apres 4 minutes
    inv.fail.on = true;
    expect(await requestQuestions(open(t), eleve, 'doc1', inv)).toEqual({ questionJob: 'echec' });
  });

  it('plafonds: 3 lots par fiche et par jour (429 plafond_validation), pas de plafond en dev', async () => {
    const run = async (env: 'dev' | 'prod') => {
      const t = await world(env);
      const inv = invoker();
      await putValidation(open(t), eleve, 'doc1', { claimIds: ['02'] }, inv);
      let last: unknown;
      for (let i = 0; i < 4; i++) {
        last = await requestQuestions(open(t), eleve, 'doc1', inv).then((x) => x, (e: unknown) => e);
        const j = (await t.store.get(keys.validJob(SID, 'doc1')))!;
        await t.store.commit([{ item: { ...j, etat: 'prete' }, when: 'any' }]);
      }
      return last;
    };
    const prod = await run('prod');
    expect(prod).toBeInstanceOf(HttpError);
    expect(prod).toMatchObject({ status: 429, code: 'plafond_validation' });
    process.env.QCM_LIMITS_DISABLED = 'true'; // `-c limits=off` (dev seulement)
    try {
      expect(await run('dev')).toEqual({ questionJob: 'en_cours' });
    } finally {
      delete process.env.QCM_LIMITS_DISABLED;
    }
  });
});

// ---- faux modele
const claim2 = "La photosynthèse produit du dioxygène grâce à la lumière.";
const GOOD = {
  qcm: [{ claimId: '02', enonce: 'Que produit la photosynthèse selon le cours ?', choix: ['du dioxygène', 'du fer', 'du sel', 'du sable'], cle: 0 }],
  trous: [{ claimId: '02', phrase: 'La photosynthèse produit du ____ grâce à la lumière.', attendu: 'dioxygène' }],
};
function fakeModel(variants: unknown, solve: (n: number) => unknown = () => ({ reponses: [{ n: 1, choix: 0 }] })) {
  const prompts: string[] = [];
  const port: ModelPort = {
    async converse(req) {
      prompts.push(req.prompt);
      const text = req.prompt.includes('Reponds a chaque question') ? JSON.stringify(solve(1)) : typeof variants === 'string' ? variants : JSON.stringify(variants);
      return { text, usage: { inputTokens: 1000, outputTokens: 300 } };
    },
  };
  let month = 0;
  const costStore: CostStore = { read: async () => ({ monthEur: month, totalEur: month }), add: async (eur) => ((month += eur), { monthEur: month, totalEur: month }) };
  return { port, costStore, prompts, spent: () => month };
}
const FAKE_ACCOUNT = '0'.repeat(12);
const ARN = `arn:aws:bedrock:eu-west-3:${FAKE_ACCOUNT}:application-inference-profile/qcm-dev-haiku`;
const gen = async (t: TestEnv, m: ReturnType<typeof fakeModel>, enabled = true) =>
  generateValidated({ ...t.deps, port: m.port, costStore: m.costStore, models: { haiku: ARN, sonnet: '' }, retryDelaysMs: [0, 0, 0] }, { sid: SID, fid: FID, docId: 'doc1' }, enabled);
async function started(t: TestEnv, ids = ['02']) {
  await putValidation(open(t), eleve, 'doc1', { claimIds: ids }, invoker());
  await requestQuestions(open(t), eleve, 'doc1', invoker());
}

describe('V1: generation des questions', () => {
  it('ecrit un QCM et un trou, marques viaValidation, la bonne reponse vient du texte; compteur de la fiche; lot pret', async () => {
    const t = await world();
    await started(t);
    const m = fakeModel(GOOD);
    expect(await gen(t, m)).toBe('prete');
    const q = (await t.store.query('DOC#doc1', 'QCM#'))[0]!;
    expect(q).toMatchObject({ viaValidation: true, claimId: '02' });
    expect((q.choix as string[])[q.cle as number]).toBe('du dioxygène');
    const g = (await t.store.query('DOC#doc1', 'GAP#'))[0]!;
    expect(g).toMatchObject({ viaValidation: true, attendu: 'dioxygène' });
    expect(g.attendu && claim2.includes(String(g.attendu))).toBe(true);
    expect((await t.store.get(keys.validJob(SID, 'doc1')))).toMatchObject({ etat: 'prete', nbQcm: 1, nbTrous: 1 });
    expect((await t.store.get(keys.doc(SID, 'doc1')))?.nbQuestions).toBe(2);
    expect(m.prompts[0]).toContain('NON verifiees');
    expect(m.spent()).toBeGreaterThan(0);
  });

  it('une bonne reponse inventee est rejetee: mot masque absent de l\'affirmation, QCM dont le controle a l\'aveugle differe', async () => {
    const t = await world();
    await started(t);
    const m = fakeModel(
      { qcm: GOOD.qcm, trous: [{ claimId: '02', phrase: 'La photosynthèse produit du ____ grâce à la lumière.', attendu: 'azote' }] },
      () => ({ reponses: [{ n: 1, choix: 1 }] }),
    );
    expect(await gen(t, m)).toBe('echec'); // plus rien de publiable
    expect(await t.store.query('DOC#doc1', 'QCM#')).toHaveLength(0);
    expect(await t.store.query('DOC#doc1', 'GAP#')).toHaveLength(0);
    expect(await t.store.get(keys.validJob(SID, 'doc1'))).toMatchObject({ etat: 'echec', errorCode: 'aucune_question' });
  });

  it('une question sur une affirmation non validee n\'est jamais ecrite (claimId hors du lot)', async () => {
    const t = await world();
    await started(t);
    const m = fakeModel({ qcm: [{ ...GOOD.qcm[0], claimId: '03' }, { ...GOOD.qcm[0], claimId: '04' }, { ...GOOD.qcm[0], claimId: '01' }], trous: [] });
    expect(await gen(t, m)).toBe('echec');
    expect(await t.store.query('DOC#doc1', 'QCM#')).toHaveLength(0);
  });

  it('sortie illisible: lot en echec, rien de publie, validations conservees', async () => {
    const t = await world();
    await started(t);
    expect(await gen(t, fakeModel('pas du json'))).toBe('echec');
    expect(await t.store.get(keys.validJob(SID, 'doc1'))).toMatchObject({ etat: 'echec' });
    expect(await valids(t)).toHaveLength(1);
  });

  it('interrupteur ferme ou lot absent: rien (aucun appel)', async () => {
    const t = await world();
    const m = fakeModel(GOOD);
    expect(await gen(t, m, false)).toBe('ignore');
    expect(await gen(t, m)).toBe('ignore'); // pas de lot ouvert
    expect(m.prompts).toHaveLength(0);
  });

  it('une seule reprise: une affirmation qui a deja ses questions n\'est pas regeneree', async () => {
    const t = await world();
    await started(t);
    await gen(t, fakeModel(GOOD));
    await requestQuestions(open(t), eleve, 'doc1', invoker()).then(() => undefined, (e: unknown) => expect(e).toMatchObject({ code: 'rien_a_valider' }));
  });
});

describe('V1: tirage, points, classement, partage', () => {
  async function played() {
    const t = await world('dev');
    await started(t);
    await gen(t, fakeModel(GOOD));
    return t;
  }
  const ids = async (t: TestEnv) => (await getSession(t.deps, studentCtx, 'doc1', '5')).questions;

  it('tant que la validation existe: la question est tiree (une seule par affirmation et par test), marquee « validated », sans cle', async () => {
    const t = await played();
    const qs = await ids(t);
    expect(qs).toHaveLength(1);
    expect((qs[0] as { validated?: boolean }).validated).toBe(true);
    expect(JSON.stringify(qs)).not.toMatch(/"cle"|attendu/);
  });

  it('annuler la validation retire les questions du tirage; revalider les remet sans nouvel appel', async () => {
    const t = await played();
    await deleteValidation(open(t), eleve, 'doc1', { all: true });
    expect((await getSession(t.deps, studentCtx, 'doc1', '5')).available).toBe(0); // plus aucune question tirable
    await putValidation(open(t), eleve, 'doc1', { claimIds: ['02'] }, invoker());
    expect(await ids(t)).toHaveLength(1);
  });

  it('points: mêmes points de base (5), mais hors classement familial', async () => {
    const t = await played();
    const q = (await ids(t))[0]!;
    t.clk.advance(2500);
    const r = await postAnswer(t.deps, studentCtx, { questionId: q.questionId, choice: q.kind === 'qcm' ? 'du dioxygène' : 'dioxygène' });
    expect(r.xpGained).toBe(5);
    const wk = (await t.store.query(`FAMILY#${FID}`, 'WEEK#')).find((w) => w.SK.endsWith(`#${SID}`));
    expect(Number(wk?.xp ?? 0)).toBe(0); // hors classement
    expect((await t.store.get(keys.profile(SID)))?.xp).toBe(5);
  });

  it('validation annulee pendant un test ouvert: la reponse est corrigee mais ne rapporte rien', async () => {
    const t = await played();
    const q = (await ids(t))[0]!;
    await deleteValidation(open(t), eleve, 'doc1', { all: true });
    t.clk.advance(2500);
    const r = await postAnswer(t.deps, studentCtx, { questionId: q.questionId, choice: q.kind === 'qcm' ? 'du dioxygène' : 'dioxygène' });
    expect(r).toMatchObject({ correct: true, xpGained: 0, retired: true });
  });

  it('une question verifiee reste au classement (non-regression)', async () => {
    const t = testDeps({ env: 'dev' });
    await seed(t, { nQcm: 3 });
    const ses = await getSession(t.deps, studentCtx, 'doc1', '5');
    t.clk.advance(2500);
    expect((await postAnswer(t.deps, studentCtx, { questionId: ses.questions[0]!.questionId, choice: 'B' })).xpGained).toBe(5);
    const wk = (await t.store.query(`FAMILY#${FID}`, 'WEEK#')).find((w) => w.SK.endsWith(`#${SID}`));
    expect(Number(wk?.xp)).toBe(5);
  });

  it('partage: une question nee d\'une validation n\'est jamais partageable', () => {
    expect(shareableReason({ viaValidation: true }, true, true)).toBe('validee');
    expect(shareableReason({}, true, false)).toBeNull();
  });
});
