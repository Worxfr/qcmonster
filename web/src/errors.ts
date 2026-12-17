// Catalogue d'erreurs (docs/errors.md): un code stable `QCM-<FAMILLE>-<NN>` par situation, un message simple pour un eleve de 10 a 15 ans,
// les actions proposees. `describeError` ne renvoie JAMAIS le texte brut d'une exception (navigateur, Cognito, reseau): seuls les messages
// du serveur de la liste blanche ci-dessous sont repris, parce qu'ils sont deja ecrits pour l'eleve.
import { ApiError } from './api';
import { AuthFlowError, FriendlyError } from './error-classes';
export { FriendlyError };

export type ErrorAction = 'retry' | 'reload' | 'home' | 'login' | 'report';

export interface Described {
  /** Code stable, ex. `QCM-NET-01`. Ne change jamais de sens; le message peut etre reformule. */
  code: string;
  message: string;
  actions: ErrorAction[];
  /** Identifiant de requete complet (support); absent si la requete n'a pas atteint le serveur. */
  requestId?: string;
  /** Statut HTTP de la reponse (0: pas de reponse); absent si l'erreur ne vient pas de l'API. */
  status?: number;
}

interface Entry {
  code: string;
  message: string | ((e: ApiError) => string);
  actions: ErrorAction[];
}
const R: ErrorAction[] = ['retry', 'report'];
const H: ErrorAction[] = ['home', 'report'];
const entry = (code: string, message: Entry['message'], actions: ErrorAction[] = H): Entry => ({ code, message, actions });

const date = (iso?: string) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR') : '');

export const NET = entry('QCM-NET-01', "Je n'arrive pas à joindre QCMonster. Vérifie ta connexion internet, puis réessaie.", R);
export const NET_UPLOAD = entry('QCM-NET-02', "Ta photo n'est pas partie. Vérifie ta connexion et réessaie.", R);
const SRV = entry('QCM-SRV-01', "Un problème est arrivé chez nous, ce n'est pas ta faute. Réessaie dans un instant.", ['retry', 'home', 'report']);
const BUSY = entry('QCM-SRV-02', "QCMonster est très occupé. Attends un peu et réessaie.", R);
const FAST = entry('QCM-LIM-01', 'Tu vas un peu vite. Attends quelques secondes, puis réessaie.', ['retry']);
const SESSION = entry('QCM-SES-01', 'Ta session est terminée. Reconnecte-toi pour continuer.', ['login']);
const FILE = entry('QCM-FIC-01', "Ce fichier est trop gros. Prends la photo d'un peu plus loin ou envoie moins de pages d'un coup.", R);
const DENIED = entry('QCM-DRO-01', "Cet écran n'est pas disponible avec ton compte.", ['home']);
const GONE = entry('QCM-INT-01', "Je ne trouve plus ça. Il a peut-être été supprimé.", ['home']);
const STATE = entry('QCM-ETA-01', "Ça a changé entre-temps. Recharge la page.", ['reload', 'report']);
const BAD = entry('QCM-REQ-01', "Ça n'a pas marché. Vérifie ce que tu as écrit et réessaie.", R);
export const APP = entry('QCM-APP-01', "Oups, cet écran a planté. Recharge la page.", ['reload', 'home', 'report']);
const OTHER = entry('QCM-APP-02', "Quelque chose n'a pas marché. Réessaie dans un instant.", R);

/** Un code du contrat (`Error.code`) -> son entree. Le test `errors.test.ts` echoue si un code du contrat n'a pas d'entree ici. */
export const BY_CODE: Record<string, Entry> = {
  requete_invalide: BAD,
  interdit: DENIED,
  introuvable: GONE,
  etat_invalide: STATE,
  erreur_interne: SRV,
  indisponible: SRV,
  trop_rapide: FAST,
  quota_epuise: entry('QCM-LIM-02', (e) => (e.resetDate ? `Tu as utilisé toutes tes pages ce mois-ci. Elles reviennent le ${date(e.resetDate)}.` : 'Tu as utilisé toutes tes pages ce mois-ci. Elles reviennent le mois prochain.'), ['home']),
  budget_epuise: entry('QCM-LIM-03', 'QCMonster fait une pause pour le moment. Reviens plus tard.', ['home']),
  plafond_signalements: entry('QCM-LIM-04', 'Tu as déjà envoyé plusieurs signalements aujourd\'hui. Merci, nous les lisons.', ['home']),
  dossier_nom_pris: entry('QCM-DOS-01', 'Tu as déjà un dossier avec ce nom.', ['retry']),
  dossiers_limite: entry('QCM-DOS-02', 'Tu as déjà 50 dossiers. Supprime-en un pour en créer un autre.', ['home']),
  cours_plein: entry('QCM-COU-01', 'Ce cours est complet : 30 pages et 20 parties au plus. Tu peux scanner ces pages comme un nouveau cours.', ['home']),
  fiche_trop_revisee: entry('QCM-COU-02', 'Cette fiche a été trop modifiée. Supprime-la et scanne le cours à nouveau.', ['home', 'report']),
  plafond_revisions: entry('QCM-COU-03', "Tu as atteint la limite de modifications pour aujourd'hui. Reviens demain.", ['home']),
  // #169: corriger ou retirer une phrase signalee (ecran du parent).
  phrase_introuvable: entry('QCM-COR-01', "Cette phrase n'est plus dans le cours : elle a déjà été corrigée ou retirée.", ['home']),
  phrase_modifiee: entry('QCM-COR-02', "La phrase a changé depuis que tu l'as vue. Recharge la page.", ['reload']),
  modification_impossible: entry('QCM-COR-03', "Cette modification n'est pas possible pour cette phrase. Essaie de la corriger plutôt que de la retirer.", ['home']),
  plafond_signalements_ouverts: entry('QCM-COR-04', 'Il y a déjà trois signalements en attente sur cette fiche. Attends qu\'un parent les traite.', ['home']),
  plafond_propositions: entry('QCM-COR-05', "Trop de propositions automatiques aujourd'hui. Écris la correction toi-même, ou reviens demain.", ['home']),
  aucune_question: entry('QCM-QUI-01', "Il n'y a pas encore de question pour ça. Scanne ou lis un cours d'abord.", ['home']),
  pseudo_refuse: entry('QCM-PSE-01', "Ce surnom n'est pas possible, essaie-en un autre.", ['retry']),
  pseudo_pris: entry('QCM-PSE-02', 'Ce surnom est déjà pris dans ta famille, essaie-en un autre.', ['retry']),
  titre_refuse: entry('QCM-PAR-01', "Ce titre n'est pas possible, essaie-en un autre.", ['retry']),
  questions_non_partageables: entry('QCM-PAR-02', 'Certaines questions ne peuvent pas être partagées. Choisis-en d\'autres.', ['retry']),
  plafond_partages: entry('QCM-PAR-03', 'Tu as atteint la limite de liens de partage. Supprime un lien ou reviens demain.', ['home']),
  lien_indisponible: entry('QCM-PAR-04', "Ce lien ne marche plus. Demande-en un nouveau à la personne qui te l'a envoyé.", []),
  rien_a_valider: entry('QCM-VAL-01', "Il n'y a rien à valider ici pour le moment.", ['reload']),
  affirmation_contredite: entry('QCM-VAL-02', 'Des sources disent le contraire de cette phrase : tu ne peux pas la valider. Relis ton cours ou demande à ton professeur.', ['home']),
  plafond_validation: entry('QCM-VAL-03', "Tu as déjà demandé assez de questions aujourd'hui pour tes phrases validées. Reviens demain.", ['home']),
  matiere_non_prevue: entry('QCM-EXO-01', 'Les exercices existent pour les maths et la physique-chimie.', ['home']),
  plafond_exercices: entry('QCM-EXO-02', "Tu as atteint la limite d'exercices : 5 par fiche, et un nouveau par fiche et par jour. Travaille un exercice déjà prêt, ou reviens demain.", ['home']),
  fiche_trop_courte: entry('QCM-EXO-03', 'Cette fiche est trop courte pour fabriquer un exercice. Scanne un cours plus complet.', ['home']),
  pas_encore: entry('QCM-EXO-04', "Essaie d'abord l'exercice. Tu pourras voir la solution après une correction, ou après 3 indices et 10 minutes.", ['home']),
  solution_vue: entry('QCM-EXO-05', 'Tu as déjà vu la solution : cette copie ne rapporte plus de points.', ['home']),
  trop_tot: entry('QCM-EXO-06', 'Prends le temps de faire l\'exercice, puis rends ta copie. Tu peux réessayer dans un instant.', ['retry']),
  deja_en_cours: entry('QCM-EXO-07', "Une correction est déjà en route. Attends son retour avant d'en envoyer une autre.", ['home']),
  quota_copies: entry('QCM-EXO-08', (e) => (e.resetDate ? `Tu as utilisé toutes tes pages de copie ce mois-ci. Elles reviennent le ${date(e.resetDate)}.` : 'Tu as utilisé toutes tes pages de copie ce mois-ci. Elles reviennent le mois prochain.'), ['home']),
  plafond_copies: entry('QCM-EXO-09', 'Tu as atteint la limite de corrections : 3 par exercice et 5 par jour. Regarde la solution, ou reviens demain.', ['home']),
  copie_deja_rendue: entry('QCM-EXO-10', 'Cette photo a déjà été rendue. Prends ta copie du moment en photo.', ['retry']),
  en_correction: entry('QCM-EXO-11', 'La correction est encore en cours. Attends son retour, puis tu pourras supprimer cette copie.', ['home']),
};

/** Messages du serveur deja ecrits pour l'eleve: repris tels quels. Les autres codes ont leur texte propre ci-dessus. */
/** Codes generiques dont le message precis (ecrit pour l'eleve par le handler) vaut mieux que le texte du catalogue. Les autres codes ont un texte fixe ci-dessus. */
const SERVER_MESSAGE_CODES = new Set(['requete_invalide', 'etat_invalide', 'interdit', 'introuvable', 'indisponible']);
const GENERIC_SERVER_MESSAGES = new Set(['Requête invalide', 'Erreur interne', 'Introuvable', 'État incompatible', 'Réessaie', 'Accès refusé', "Reserve a l'eleve", 'Réservé au parent']);

const NETWORK_TEXT = /failed to fetch|load failed|networkerror|network request failed|network error|fetch failed/i;
/** Noms d'erreurs de la bibliotheque Cognito (`e.name` ou `e.code`). */
const COGNITO_LOGIN = new Set(['NotAuthorizedException', 'UserNotFoundException']);
const COGNITO_WAIT = new Set(['TooManyRequestsException', 'LimitExceededException']);
const COGNITO_CONFIRM = new Set(['UserNotConfirmedException', 'PasswordResetRequiredException']);
const CON_LOGIN = entry('QCM-CON-01', "L'identifiant ou le mot de passe n'est pas bon.", ['retry']);
const CON_WAIT = entry('QCM-CON-02', 'Trop d\'essais. Attends quelques minutes, puis réessaie.', ['retry']);
const COGNITO_CODE = new Set(['CodeMismatchException', 'ExpiredCodeException']);
const CON_CODE = entry('QCM-CON-05', "Ce code n'est pas bon ou a expiré. Réessaie.", ['retry']);
const CON_CONFIRM = entry('QCM-CON-03', 'Ton compte doit encore être confirmé. Demande de l\'aide à ton parent.', ['home']);

/** Entrees sans code du contrat (statut HTTP, Cognito, erreur inconnue): reprises dans docs/errors.md. */
export const EXTRA: Record<string, Entry> = { 'HTTP 401': SESSION, 'HTTP 413': FILE, 'HTTP 502/503/504': BUSY, 'Cognito: refus (connexion)': CON_LOGIN, 'Cognito: trop d\'essais': CON_WAIT, 'Cognito: compte a confirmer': CON_CONFIRM, 'Cognito: code MFA': CON_CODE, 'erreur inconnue': OTHER };

export interface DescribeOptions {
  /** `login`: un refus Cognito veut dire « mauvais mot de passe »; ailleurs il veut dire « session perdue ». */
  where?: 'login';
}

function resolve(e: unknown, opts: DescribeOptions): { entry: Entry; err?: ApiError; requestId?: string } {
  if (e instanceof ApiError) {
    if (e.status === 0 || e.code === 'reseau') return { entry: NET };
    const id = e.requestId;
    const byCode = BY_CODE[e.code];
    if (e.status === 401) return { entry: SESSION, err: e, requestId: id };
    if (byCode && !(e.status === 503 && e.code === 'etat_invalide')) return { entry: byCode, err: e, requestId: id };
    if (e.status === 503 && e.code === 'etat_invalide') return { entry: SRV, err: e, requestId: id };
    const byStatus =
      e.status === 413 ? FILE : e.status === 429 ? FAST : e.status === 403 ? DENIED : e.status === 404 ? GONE : e.status === 409 ? STATE : e.status === 400 ? BAD
      : e.status === 502 || e.status === 503 || e.status === 504 ? BUSY : e.status >= 500 ? SRV : OTHER;
    return { entry: byStatus, err: e, requestId: id };
  }
  if (e instanceof FriendlyError) return { entry: entry('QCM-APP-03', e.message, ['retry']) };
  if (e instanceof AuthFlowError) return { entry: entry('QCM-CON-04', e.message, ['retry']) };
  const name = (e as { name?: unknown; code?: unknown } | null)?.name ?? (e as { code?: unknown } | null)?.code;
  const text = e instanceof Error ? e.message : '';
  if (NETWORK_TEXT.test(text) || NETWORK_TEXT.test(String(name ?? ''))) return { entry: NET };
  if (typeof name === 'string') {
    if (COGNITO_WAIT.has(name)) return { entry: CON_WAIT };
    if (COGNITO_CONFIRM.has(name)) return { entry: CON_CONFIRM };
    if (COGNITO_CODE.has(name)) return { entry: CON_CODE };
    if (COGNITO_LOGIN.has(name)) return { entry: opts.where === 'login' ? CON_LOGIN : SESSION };
  }
  if (/^(session absente|non connecte)$/i.test(text)) return { entry: SESSION };
  if (/^Envoi impossible/.test(text)) return { entry: NET_UPLOAD };
  return { entry: OTHER };
}

export function describeError(e: unknown, opts: DescribeOptions = {}): Described {
  const { entry: en, err, requestId } = resolve(e, opts);
  let message = typeof en.message === 'function' ? (err ? en.message(err) : '') : en.message;
  if (err && SERVER_MESSAGE_CODES.has(err.code) && err.message && !GENERIC_SERVER_MESSAGES.has(err.message) && err.message.length <= 200 && !/^Erreur \d{3}$/.test(err.message) && !/^[A-Za-z ]*(too many|forbidden|unauthorized|not found|bad request)/i.test(err.message)) message = err.message;
  return { code: en.code, message, actions: en.actions, ...(requestId ? { requestId } : {}), ...(e instanceof ApiError ? { status: e.status } : {}) };
}

/** Forme courte pour l'ecran et le support: 8 premiers caracteres de l'identifiant de requete, en minuscules. */
export const shortRequestId = (id?: string): string | undefined => (id ? id.replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toLowerCase() : undefined);

// shortcut: les ecrans gardent leurs erreurs sous forme de TEXTE (state string). `errMessage` renvoie ce texte et retient la description complete (code, identifiant de requete,
// actions) sous ce texte; `ErrorBox` la retrouve par le texte. Deux erreurs differentes au texte identique partagent la derniere description. A remplacer par un etat structure
// si un ecran doit un jour montrer deux erreurs de meme texte en meme temps.
const seen = new Map<string, Described>();
export function errMessage(e: unknown, opts: DescribeOptions = {}): string {
  const d = describeError(e, opts);
  seen.delete(d.message);
  seen.set(d.message, d);
  if (seen.size > 50) seen.delete(seen.keys().next().value as string);
  return d.message;
}
export const describedOf = (message: string | null | undefined): Described | undefined => (message ? seen.get(message) : undefined);
