// « Signaler un probleme » (support, contrat 1.13.0, docs/ERRORS-report-design.md section 4).
// Contexte MINIMAL en liste fermee, jamais de photo, de texte de cours ni de reponse. Stocke 90 jours, e-mail groupe par le sujet SNS d'alerte existant.
import { keys, sha256, type Key } from '../../../shared/ddb/keys.js';
import { log } from '../../../shared/log/index.js';
import { BugReportRequestSchema } from '../../../shared/contract/generated/schemas.js';
import { badRequest, forbidden, HttpError, notFound, type Auth } from '../lib/http.js';

export const BUG_PER_DAY = 5;
export const BUG_TTL_S = 90 * 86_400;
/** Au plus un e-mail par fenetre; les signalements suivants sont comptes et annonces dans l'e-mail suivant. */
export const BUG_MAIL_WINDOW_S = 600;
export const MASK = '[masqué]';

const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/g;
const PHONE = /(?:\+?\d[\s.-]?){8,}\d/g;
const URL_LIKE = /\b(?:https?:\/\/|www\.)\S+/gi;
/** Adresses, numeros et liens du commentaire sont remplaces plutot que refuses (un refus decouragerait le signalement). Un nom propre n'est PAS detecte (limite connue, registre T9). */
export const maskComment = (s: string): string => s.replace(URL_LIKE, MASK).replace(EMAIL, MASK).replace(PHONE, MASK).trim();

/** Corps strict: tout champ hors liste est refuse (400), l'ecran n'a aucun autre moyen de faire entrer une donnee. */
const BodySchema = BugReportRequestSchema.strict();
export type BugBody = ReturnType<typeof BodySchema.parse>;

export interface BugDb {
  put(item: Key & Record<string, unknown>): Promise<void>;
  /** Incremente le compteur; false si `max` est deja atteint (rien n'est ecrit). */
  bump(key: Key, max: number, ttl: number): Promise<boolean>;
  /** Reserve la fenetre d'e-mail: `send` vrai pour le premier de la fenetre (avec le nombre de signalements regroupes avant), sinon le compte est incremente. */
  mailSlot(key: Key, nowS: number, windowS: number): Promise<{ send: boolean; missed: number }>;
  queryDay(day: string, limit: number): Promise<Record<string, unknown>[]>;
}
export interface BugDeps {
  db: BugDb;
  env: string;
  now: () => Date;
  /** 6 caracteres [a-z0-9] aleatoires. */
  newRef: () => string;
  notify: (subject: string, message: string) => Promise<void>;
  enabled: boolean;
}

export const actorOf = (sub: string): string => sha256(sub).slice(0, 16);

export function parseBug(raw: unknown): BugBody {
  const r = BodySchema.safeParse(raw);
  if (!r.success) throw badRequest();
  // Un segment de 20 caracteres ou plus dans l'ecran est un identifiant (cours, fiche): refuse, jamais stocke.
  if (r.data.screen && /[0-9A-Za-z_-]{20,}/.test(r.data.screen)) throw badRequest();
  return r.data;
}

const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ');

export async function createBugReport(deps: BugDeps, auth: Auth, body: BugBody): Promise<{ ref: string }> {
  if (!deps.enabled) throw notFound();
  if ((auth.role !== 'eleve' && auth.role !== 'parent') || !auth.familyId) throw forbidden();
  const at = deps.now();
  const day = at.toISOString().slice(0, 10);
  const nowS = Math.floor(at.getTime() / 1000);
  if (!(await deps.db.bump(keys.bugCount(actorOf(auth.sub), day), BUG_PER_DAY, nowS + 2 * 86_400))) throw new HttpError(429, 'plafond_signalements', "Tu as déjà envoyé plusieurs signalements aujourd'hui");
  const ref = `r-${deps.newRef()}`;
  const comment = body.comment ? maskComment(body.comment) : undefined;
  const item = {
    ...keys.bugReport(day, `${at.toISOString()}#${ref}`),
    ref, role: auth.role, at: at.toISOString(),
    ...(body.errorCode ? { errorCode: body.errorCode } : {}),
    ...(body.status !== undefined ? { status: body.status } : {}),
    ...(body.screen ? { screen: body.screen } : {}),
    ...(body.appVersion ? { appVersion: body.appVersion } : {}),
    ...(body.requestId ? { requestId: body.requestId } : {}),
    ...(body.browser ? { browser: body.browser } : {}),
    ...(body.at ? { clientAt: body.at } : {}),
    ...(comment ? { comment } : {}),
    family: actorOf(auth.familyId), // empreinte tronquee, jamais l'identifiant
    ttl: nowS + BUG_TTL_S,
  };
  await deps.db.put(item);
  log({ step: 'bugreport', status: 'ok' });
  try {
    const slot = await deps.db.mailSlot(keys.bugMail(deps.env), nowS, BUG_MAIL_WINDOW_S);
    if (slot.send) {
      const lines = [`Référence : ${ref}`, `Rôle : ${auth.role}`, `Code : ${body.errorCode ?? '-'}`, `Écran : ${body.screen ?? '-'}`, `Version : ${body.appVersion ?? '-'}`, `Requête : ${body.requestId ?? '-'}`, `Navigateur : ${body.browser ?? '-'}`, `Commentaire : ${comment ?? '-'}`];
      if (slot.missed > 0) lines.push('', `${slot.missed} autre(s) signalement(s) depuis l'e-mail précédent : voir l'écran d'administration.`);
      await deps.notify(oneLine(`[QCMonster ${deps.env}] Signalement ${body.errorCode ?? 'sans code'} ${ref}`).slice(0, 100), lines.join('\n'));
    }
  } catch {
    log({ step: 'bugreport-mail', status: 'error' }); // le signalement est deja enregistre: l'e-mail est un plus
  }
  return { ref };
}

export async function listBugReports(deps: BugDeps, dayParam: unknown): Promise<{ day: string; items: Record<string, unknown>[] }> {
  const day = dayParam ?? deps.now().toISOString().slice(0, 10);
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) throw badRequest();
  const rows = await deps.db.queryDay(day, 100);
  const keep = ['ref', 'at', 'role', 'errorCode', 'status', 'screen', 'appVersion', 'requestId', 'browser', 'comment'];
  return { day, items: rows.map((r) => Object.fromEntries(keep.filter((k) => r[k] !== undefined).map((k) => [k, r[k]]))) };
}
