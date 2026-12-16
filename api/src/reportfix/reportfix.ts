// #169 (docs/REPORTFIX-design.md): un signalement valide par le parent corrige ou retire la phrase signalee.
// Routes (parent seul): GET /family/reports, GET /reports/{id}, POST /reports/{id}/proposal, POST /reports/{id}/apply, POST /reports/{id}/undo.
// L'application passe par la machine M1 (`startRevision`): aucune ecriture directe dans CLAIM#, VERDICT# ou le cours en dehors d'elle. Seule l'annulation ecrit
// elle-meme (restauration de l'etat exact, sans modele). Aucun texte de cours ni commentaire dans les journaux ni les erreurs (messages constants).
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { z } from 'zod';
import { invokeModel } from '../../../shared/bedrock.js';
import { keys, sha256 } from '../../../shared/ddb/keys.js';
import { FixItemSchema, SignalementItemSchema } from '../../../shared/items.js';
import { checkReplacement, fixPrompt, ModelFixSchema, OPEN_REPORTS_PER_DOC, PROPOSALS_PER_FAMILY_PER_DAY, sanitizeProposal, SYSTEM_FIX, type Proposal } from '../../../shared/reportfix.js';
import { dayParis, iso, ttlIn, type Ctx } from '../pipeline/ctx.js';
import { bodyOf, callerOf, fail, json, pathId, type Caller } from '../pipeline/http.js';
import type { Item } from '../pipeline/ports.js';
import { sentencesOf } from '../pipeline/job.js';
import { ModelOutputError, parseModelJson } from '../pipeline/text.js';
import { startRevision } from '../revise/create.js';
import { MSG_REVISION } from '../revise/lock.js';
import { fichesOf, loadCours, etatOf, type Changes } from '../revise/store.js';
import { HttpError } from '../pipeline/http.js';

type Res = Promise<APIGatewayProxyStructuredResultV2>;
/** Signalements rendus par `family-reports` (chacun coute plusieurs lectures pour `hasSentence`): les plus recents d'abord. */
const LIST_MAX = 20;

export const MSG_FIX = {
  off: 'Introuvable',
  noSentence: 'Ce signalement ne désigne pas une phrase du cours',
  alreadyDone: 'Cette phrase a déjà été traitée',
  changed: 'La phrase a changé depuis l’aperçu',
  inProgress: 'Une correction est déjà en cours ou appliquée pour ce signalement',
  textRefused: 'Texte refusé',
  proposalLimit: 'Trop de propositions aujourd’hui, réessaie demain',
  reportLimit: 'Trop de signalements ouverts sur cette fiche',
  cannotUndo: 'Cette correction ne peut pas être annulée',
} as const;

/** Parent seul (403 sinon); interrupteurs: REPORTFIX_ENABLED ET REVISE_ENABLED (la correction passe par la machine M1). */
async function parentOf(ctx: Ctx, event: APIGatewayProxyEventV2, needRevise = true): Promise<Caller> {
  if (ctx.cfg?.reportfixEnabled !== true || (needRevise && ctx.cfg?.reviseEnabled !== true)) return fail('introuvable', MSG_FIX.off);
  const c = await callerOf(ctx, event);
  if (c.role !== 'parent') return fail('interdit', 'Réservé au parent');
  return c;
}

const nameOf = (s: Item | undefined): string => (typeof s?.displayName === 'string' ? s.displayName : String(s?.pseudo ?? '').replace(/-[a-z0-9]{4}$/i, ''));

interface Located {
  rep: Item;
  data: z.infer<typeof SignalementItemSchema>;
  sid?: string;
  student?: Item;
  doc?: Item;
}
/** Le signalement de LA famille du jeton (la cle porte son identifiant: une autre famille n'existe pas ici), l'eleve et la fiche. */
async function locate(ctx: Ctx, fid: string, reportId: string): Promise<Located> {
  const rep = await ctx.db.get(keys.report(fid, reportId));
  const parsed = SignalementItemSchema.safeParse(rep);
  if (!rep || !parsed.success) return fail('introuvable', 'Introuvable');
  const students = await ctx.db.query(`FAMILY#${fid}`, 'STUDENT#');
  const declared = typeof rep.studentId === 'string' ? [rep.studentId] : [];
  for (const sid of [...declared, ...students.map((s) => s.SK.slice('STUDENT#'.length))]) {
    const student = students.find((s) => s.SK === `STUDENT#${sid}`);
    if (!student) continue;
    const doc = await ctx.db.get(keys.doc(sid, parsed.data.docId));
    if (doc) return { rep, data: parsed.data, sid, student, doc };
  }
  return { rep, data: parsed.data };
}

interface Sentence {
  coursId: string;
  phraseId: string;
  text: string;
  page: number;
  claimNn: number;
  /** Numeros des affirmations non retirees nees de cette phrase. */
  claims: number[];
  cours: Item;
  texts: Item[];
  blocks: Item | undefined;
}
/** La phrase du cours visee par le signalement, ou la raison pour laquelle il n'y en a pas. */
async function sentenceOf(ctx: Ctx, l: Located): Promise<Sentence | { reason: 'sans_phrase' | 'deja_traitee' }> {
  const nn = l.data.claimId;
  if (!l.sid || !l.doc || nn === undefined || typeof l.doc.coursId !== 'string') return { reason: 'sans_phrase' };
  const retired = new Set(((l.doc.claimsRetired as number[] | undefined) ?? []).map(Number));
  const all = await ctx.db.query(`DOC#${l.data.docId}`, 'CLAIM#'); // Query et non Get: le role de lecture n'a pas GetItem sur DOC#
  const claim = all.find((c) => Number(c.SK.slice('CLAIM#'.length)) === Number(nn));
  const phraseId = (claim?.origine as { phraseId?: string } | undefined)?.phraseId;
  if (!claim || !phraseId) return { reason: 'sans_phrase' };
  if (retired.has(Number(nn))) return { reason: 'deja_traitee' };
  const cours = await ctx.db.get(keys.cours(l.sid, l.doc.coursId));
  if (!cours) return { reason: 'sans_phrase' };
  const { texts, blocks } = await loadCours(ctx, l.sid, l.doc.coursId, cours);
  const s = sentencesOf(texts).find((x) => x.id === phraseId);
  if (!s) return { reason: 'deja_traitee' };
  const claims = all
    .filter((c) => (c.origine as { phraseId?: string } | undefined)?.phraseId === phraseId && !retired.has(Number(c.SK.slice('CLAIM#'.length))))
    .map((c) => Number(c.SK.slice('CLAIM#'.length)));
  const page = Number(/^p(\d+)-/.exec(phraseId)?.[1] ?? 1);
  return { coursId: l.doc.coursId, phraseId, text: s.text, page, claimNn: Number(nn), claims, cours, texts, blocks };
}

type FixState = { state: 'en_cours' | 'termine' | 'echec'; action: 'corriger' | 'retirer'; errorCode?: string };
async function fixStateOf(ctx: Ctx, l: Located): Promise<FixState | undefined> {
  const fix = l.data.fix;
  if (!fix || !l.sid) return undefined;
  const job = await ctx.db.get(keys.job(l.sid, fix.revisionId));
  const e = job ? etatOf(job) : 'echec';
  return { state: e === 'terminee' ? 'termine' : e, action: fix.action, ...(e === 'echec' ? { errorCode: 'modification_echouee' } : {}) };
}

async function itemView(ctx: Ctx, l: Located, sentence: Sentence | { reason: string }) {
  const fix = await fixStateOf(ctx, l);
  return {
    reportId: l.rep.SK.slice('REPORT#'.length),
    docId: l.data.docId,
    ...(typeof l.doc?.titre === 'string' ? { docTitle: l.doc.titre } : {}),
    ...(l.sid ? { studentId: l.sid, studentName: nameOf(l.student) } : {}),
    ...(l.data.claimId ? { claimId: l.data.claimId } : {}),
    comment: l.data.commentaire,
    status: l.data.statut,
    createdAt: l.data.createdAt,
    hasSentence: 'text' in sentence,
    ...(!('text' in sentence) && sentence.reason === 'deja_traitee' ? { reason: 'phrase_deja_traitee' } : {}),
    ...(fix ? { fix } : {}),
  };
}

// ---------------------------------------------------------------- lecture
const StatusQ = z.enum(['ouvert', 'valide', 'rejete']);
export async function familyReports(ctx: Ctx, event: APIGatewayProxyEventV2): Res {
  const c = await parentOf(ctx, event, false);
  const q = StatusQ.safeParse(event.queryStringParameters?.status ?? 'ouvert');
  if (!q.success) return fail('requete_invalide', 'Demande invalide');
  const all = (await ctx.db.query(`FAMILY#${c.familyId}`, 'REPORT#')).filter((r) => r.statut === q.data).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, LIST_MAX);
  const items = [];
  for (const r of all) {
    const l = await locate(ctx, c.familyId, r.SK.slice('REPORT#'.length)).catch(() => undefined);
    if (l) items.push(await itemView(ctx, l, await sentenceOf(ctx, l)));
  }
  return json(200, { items });
}

export async function reportsGet(ctx: Ctx, event: APIGatewayProxyEventV2): Res {
  const c = await parentOf(ctx, event, false);
  const l = await locate(ctx, c.familyId, pathId(event, 'id'));
  const s = await sentenceOf(ctx, l);
  const view = await itemView(ctx, l, s);
  if (!('text' in s)) return json(200, view);
  const questions = (await ctx.db.query(`DOC#${l.data.docId}`)).filter((x) => (x.SK.startsWith('QCM#') || x.SK.startsWith('GAP#')) && x.retiree !== true && s.claims.includes(Number(x.claimId))).length;
  return json(200, { ...view, sentence: { text: s.text }, previewHash: sha256(s.text), ...(l.data.proposition ? { proposal: l.data.proposition } : {}), impact: { questionsRemoved: questions } });
}

// ---------------------------------------------------------------- proposition du modele
/** Une seule fois par signalement (mise en cache), seulement a l'ouverture par le parent; 20 par famille et par jour. Echec du modele: `aucune`, non mise en cache (reessayable). */
export async function reportsProposal(ctx: Ctx, event: APIGatewayProxyEventV2): Res {
  const c = await parentOf(ctx, event);
  const l = await locate(ctx, c.familyId, pathId(event, 'id'));
  if (l.data.statut !== 'ouvert') return fail('etat_invalide', 'Signalement déjà traité');
  const s = await sentenceOf(ctx, l);
  if (!('text' in s)) return fail('phrase_introuvable', s.reason === 'deja_traitee' ? MSG_FIX.alreadyDone : MSG_FIX.noSentence);
  if (l.data.proposition) return json(200, { proposal: l.data.proposition });
  const day = dayParis(ctx.now());
  const counted = await ctx.db.update(keys.reportProposalDay(c.familyId, day), { add: { n: 1 }, set: { ttl: ttlIn(ctx, 2 * 86_400) }, cond: { lt: { n: PROPOSALS_PER_FAMILY_PER_DAY } } });
  if (!counted) return fail('plafond_propositions', MSG_FIX.proposalLimit);
  let proposal: Proposal;
  let cache = true;
  try {
    // Le commentaire est une DONNEE entre balises (jamais une consigne); la sortie est validee par schema puis bornee par des controles de code.
    const r = await invokeModel({
      model: 'haiku-5.5',
      jobId: `rpt-${l.rep.SK.slice('REPORT#'.length)}`,
      step: 'signalement-proposition',
      request: { modelArn: ctx.models.haiku, system: SYSTEM_FIX, prompt: fixPrompt(s.text, l.data.commentaire), maxTokens: 400 },
      store: ctx.costStore,
      port: ctx.port,
      jobSpentEur: 0,
      jobCapEur: 0.02,
    });
    try {
      proposal = sanitizeProposal(parseModelJson(r.text, ModelFixSchema), s.text);
    } catch (e) {
      if (!(e instanceof ModelOutputError)) throw e;
      proposal = { action: 'aucune', erreur: 'sortie_invalide' };
    }
  } catch {
    proposal = { action: 'aucune', erreur: 'indisponible' }; // garde de cout, panne: le parent edite a la main
    cache = false;
  }
  if (cache) await ctx.db.update(keys.report(c.familyId, l.rep.SK.slice('REPORT#'.length)), { set: { proposition: proposal }, cond: { exists: true, absent: ['proposition'] } });
  return json(200, { proposal });
}

// ---------------------------------------------------------------- application
const ApplyBody = z.object({ action: z.enum(['corriger', 'retirer']), text: z.string().max(2000).optional(), previewHash: z.string().min(8).max(80) }).strict();

export async function reportsApply(ctx: Ctx, event: APIGatewayProxyEventV2): Res {
  const c = await parentOf(ctx, event);
  const body = ApplyBody.safeParse(bodyOf(event));
  if (!body.success) return fail('requete_invalide', 'Demande invalide');
  const reportId = pathId(event, 'id');
  const l = await locate(ctx, c.familyId, reportId);
  if (l.data.statut !== 'ouvert') return fail('etat_invalide', 'Signalement déjà traité');
  const s = await sentenceOf(ctx, l);
  if (!('text' in s)) return fail('phrase_introuvable', s.reason === 'deja_traitee' ? MSG_FIX.alreadyDone : MSG_FIX.noSentence);
  if (sha256(s.text) !== body.data.previewHash) return fail('phrase_modifiee', MSG_FIX.changed);
  if (l.data.fix) {
    const st = await fixStateOf(ctx, l);
    if (st?.state !== 'echec') return fail('etat_invalide', MSG_FIX.inProgress); // en cours ou deja appliquee; une tentative echouee peut etre refaite
  }
  const { action } = body.data;
  let changes: Changes;
  let newText: string | undefined;
  if (action === 'corriger') {
    const chk = checkReplacement(body.data.text ?? '');
    if (!chk.ok || chk.text === s.text.trim()) return fail('requete_invalide', MSG_FIX.textRefused);
    newText = chk.text;
    changes = { corrections: [{ id: s.phraseId, text: chk.text }], removed: [], added: [] };
  } else {
    changes = { corrections: [], removed: [s.phraseId], added: [] };
  }
  // Etat d'avant, lu AVANT le lancement (rev-commit reecrit la fiche bien plus tard).
  const order = sentencesOf(s.texts);
  const at = order.findIndex((x) => x.id === s.phraseId);
  const block = (s.blocks?.blocks as { id: string; sentenceIds?: string[] }[] | undefined)?.find((b) => b.sentenceIds?.includes(s.phraseId));
  const doc = l.doc!;
  const fixKey = keys.fix(c.familyId, reportId);
  const before = { ...(typeof doc.resume === 'string' ? { resume: doc.resume } : {}), ...(Array.isArray(doc.body) ? { body: doc.body } : {}), ...(Array.isArray(doc.recall) ? { recall: doc.recall } : {}), ...(typeof doc.nbQuestions === 'number' ? { nbQuestions: doc.nbQuestions } : {}) };
  // Le verrou du cours (transaction de `startRevision`) designe UN gagnant: seul lui ecrit la trace, apres avoir pris le verrou. Un appel perdant ne touche jamais `FIX#`
  // (un double clic ne peut plus effacer la trace de l'appel qui a reussi). Le lancement refuse n'a rien ecrit: rien a nettoyer.
  let started: APIGatewayProxyStructuredResultV2;
  try {
    started = await startRevision(ctx, { sid: l.sid!, fid: c.familyId }, s.coursId, changes, { reportId, parentSub: c.sub });
  } catch (e) {
    // Refus d'analyse (premiere phrase d'une partie, partie vide, texte trop court): message constant de M1, code propre.
    if (e instanceof HttpError && e.code === 'requete_invalide') return fail('modification_impossible', e.message);
    throw e;
  }
  const rev = JSON.parse(started.body ?? '{}') as { revisionId?: string; etat?: string };
  if (!rev.revisionId) throw new Error('revision sans identifiant');
  const trace = FixItemSchema.parse({
    ...fixKey,
    docId: l.data.docId,
    studentId: l.sid!,
    coursId: s.coursId,
    phraseId: s.phraseId,
    action,
    ancienTexte: s.text,
    ...(newText ? { nouveauTexte: newText } : {}),
    apres: at > 0 ? order[at - 1].id : null,
    bloc: block?.id ?? null,
    page: s.page,
    revisionId: rev.revisionId,
    parSub: c.sub,
    leIso: iso(ctx),
    fiche: before,
  });
  // `attribute_not_exists`: une trace existante n'est remplacee que si elle est annulee ou vient d'une autre revision (reapplication apres annulation ou echec).
  if (!(await ctx.db.put(trace as Item, true))) {
    const old = await ctx.db.get(fixKey);
    if (old && (old.annuleLe !== undefined || old.revisionId !== rev.revisionId)) await ctx.db.put(trace as Item);
  }
  await ctx.db.update(keys.report(c.familyId, reportId), { set: { fix: { revisionId: rev.revisionId, action, at: iso(ctx) } }, cond: { exists: true, eq: { statut: 'ouvert' } } });
  return json(202, { reportId, status: 'ouvert', fix: { state: rev.etat === 'terminee' ? 'termine' : 'en_cours', action } });
}

// ---------------------------------------------------------------- annulation (sans modele)
/** Restaure l'etat exact d'avant (design 6). Possible tant que la phrase n'a pas ete modifiee depuis et que le cours n'est pas verrouille. */
export async function reportsUndo(ctx: Ctx, event: APIGatewayProxyEventV2): Res {
  const c = await parentOf(ctx, event);
  const reportId = pathId(event, 'id');
  const l = await locate(ctx, c.familyId, reportId);
  const parsed = FixItemSchema.safeParse(await ctx.db.get(keys.fix(c.familyId, reportId)));
  if (!parsed.success || !l.sid || !l.data.fix || parsed.data.annuleLe) return fail('etat_invalide', MSG_FIX.cannotUndo);
  const fx = parsed.data as z.infer<typeof FixItemSchema> & { bloc?: string | null; page?: number; undoing?: boolean };
  const job = await ctx.db.get(keys.job(l.sid, l.data.fix.revisionId));
  if (!job || job.state !== 'termine') return fail('etat_invalide', MSG_FIX.cannotUndo);
  const sid = l.sid;
  const head = await ctx.db.get(keys.cours(sid, fx.coursId));
  if (!head) return fail('etat_invalide', MSG_FIX.cannotUndo);
  if (typeof head.appendJobId === 'string') return fail('etat_invalide', MSG_REVISION.other);
  const tag = `fix:${reportId}`;
  const f = fichesOf(job).find((x) => x.docId === fx.docId);
  // Une autre modification terminee du meme cours apres celle-ci a pu reecrire la fiche (resume, paragraphes, rappel): restaurer l'instantane d'avant l'ecraserait.
  if (!fx.undoing) {
    const later = (await ctx.db.query(`STUDENT#${sid}`, 'JOB#')).some((j) => j.kind === 'revision' && j.coursId === fx.coursId && j.state === 'termine' && j.SK > job.SK); // identifiants ULID: l'ordre des cles est l'ordre de creation
    if (later) return fail('phrase_modifiee', MSG_FIX.changed);
  }

  if (!(fx as { undoing?: boolean }).undoing) {
    const { texts, blocks } = await loadCours(ctx, sid, fx.coursId, head);
    const now = sentencesOf(texts).find((x) => x.id === fx.phraseId);
    if (fx.action === 'corriger' ? now?.text !== fx.nouveauTexte : now !== undefined) return fail('phrase_modifiee', MSG_FIX.changed);
    const ops = restoreText(texts, blocks, fx, head);
    if (!ops) return fail('etat_invalide', MSG_FIX.cannotUndo);
    const ok = await ctx.db.transact([
      { key: keys.cours(sid, fx.coursId), spec: { set: { nbPhrases: Number(head.nbPhrases) + (fx.action === 'retirer' ? 1 : 0) }, cond: { exists: true, absent: ['appendJobId'], eq: { nbPhrases: head.nbPhrases } } } },
      { key: keys.fix(c.familyId, reportId), spec: { set: { undoing: true }, cond: { exists: true, absent: ['annuleLe', 'undoing'] } } },
      ...ops,
    ]);
    if (!ok) return fail('etat_invalide', MSG_REVISION.other);
  }
  // Fiche, affirmations, questions: rejouables (rien n'est ajoute deux fois).
  if (f) {
    const header = await ctx.db.get(keys.doc(sid, fx.docId));
    if (header) {
      const claims = await ctx.db.query(`DOC#${fx.docId}`, 'CLAIM#');
      const born = claims.map((x) => Number(x.SK.slice('CLAIM#'.length))).filter((n) => n > f.claimMax && (claims.find((x) => Number(x.SK.slice('CLAIM#'.length)) === n)?.origine as { phraseId?: string } | undefined)?.phraseId === fx.phraseId);
      const back = new Set(f.retired.map(Number));
      const retired = [...new Set([...((header.claimsRetired as number[] | undefined) ?? []).map(Number).filter((n) => !back.has(n)), ...born])].sort((a, b) => a - b);
      const part = await ctx.db.query(`DOC#${fx.docId}`);
      const nnOf = (sk: string) => Number(sk.slice(4)) || 0;
      let active = 0;
      for (const q of part.filter((x) => x.SK.startsWith('QCM#') || x.SK.startsWith('GAP#'))) {
        const isNew = nnOf(q.SK) > (q.SK.startsWith('QCM#') ? f.qcmMax : f.gapMax);
        const mine = back.has(Number(q.claimId)) && q.retiree === true && (q.retireePar === undefined || q.retireePar === tag);
        if (isNew && q.retiree !== true) await ctx.db.update({ PK: q.PK, SK: q.SK }, { set: { retiree: true, retireePar: tag }, cond: { exists: true } });
        else if (mine) {
          await ctx.db.update({ PK: q.PK, SK: q.SK }, { set: { retiree: false }, remove: ['retireePar'], cond: { exists: true } });
          active++;
        } else if (!isNew && q.retiree !== true) active++;
      }
      const fiche = fx.fiche ?? {};
      await ctx.db.update(keys.doc(sid, fx.docId), {
        set: { claimsRetired: retired, nbQuestions: active, ...(fiche.resume !== undefined ? { resume: fiche.resume } : {}), ...(fiche.body ? { body: fiche.body } : {}), ...(fiche.recall ? { recall: fiche.recall } : {}) },
        cond: { exists: true },
      });
    }
  }
  await ctx.db.update(keys.fix(c.familyId, reportId), { set: { annuleLe: iso(ctx), annulePar: c.sub }, cond: { exists: true } });
  // Le signalement redevient ouvert (le parent peut en decider autrement); `xpPaid` reste pose: une nouvelle validation ne repaie pas.
  await ctx.db.update(keys.report(c.familyId, reportId), { set: { statut: 'ouvert' }, remove: ['fix'], cond: { exists: true } });
  return json(200, { reportId, status: 'ouvert' });
}

/** Operations d'ecriture du texte (page, blocs) qui remettent l'ancienne phrase; `undefined` si sa place n'existe plus (bloc ou page disparus). */
function restoreText(texts: Item[], blocks: Item | undefined, fx: z.infer<typeof FixItemSchema> & { bloc?: string | null; page?: number }, head: Item) {
  const page = texts.find((t) => Number(t.page) === (fx.page ?? Number(/^p(\d+)-/.exec(fx.phraseId)?.[1])));
  if (!page) return undefined;
  const sentences = (page.sentences as { id: string; text: string; [k: string]: unknown }[]).map((s) => ({ ...s }));
  if (fx.action === 'corriger') {
    const s = sentences.find((x) => x.id === fx.phraseId);
    if (!s) return undefined;
    s.text = fx.ancienTexte;
    return [{ put: { ...page, sentences } as Item }];
  }
  const at = fx.apres ? sentences.findIndex((x) => x.id === fx.apres) : -1;
  sentences.splice(at + 1, 0, { id: fx.phraseId, text: fx.ancienTexte });
  const ops: { put: Item }[] = [{ put: { ...page, sentences } as Item }];
  const list = blocks?.blocks as { id: string; sentenceIds?: string[] }[] | undefined;
  if (list) {
    const b = list.find((x) => x.id === fx.bloc);
    if (!b?.sentenceIds) return undefined; // le bloc a disparu (il etait reduit a cette phrase): pas de restauration silencieuse
    const k = fx.apres ? b.sentenceIds.indexOf(fx.apres) : -1;
    b.sentenceIds.splice(k + 1, 0, fx.phraseId);
    ops.push({ put: { ...blocks!, blocks: list } as Item });
  }
  void head;
  return ops;
}

/** Plafond de signalements ouverts par eleve et par fiche (docs-report). */
export async function checkOpenReports(ctx: Ctx, fid: string, docId: string, sid: string): Promise<void> {
  const open = (await ctx.db.query(`FAMILY#${fid}`, 'REPORT#')).filter((r) => r.docId === docId && r.statut === 'ouvert' && (r.studentId === sid || r.studentId === undefined));
  if (open.length >= OPEN_REPORTS_PER_DOC) fail('plafond_signalements_ouverts', MSG_FIX.reportLimit);
}
