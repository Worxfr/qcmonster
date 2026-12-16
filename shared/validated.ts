// Statut « non verifie mais valide » (docs/VALIDATED-design.md). Fonctions pures et constantes, sans acces a la base ni module Node:
// importables par l'API, le site et les tests. Le verdict d'une affirmation n'est JAMAIS modifie: la validation est un element a part (`VALID#`).
export type ClaimStatus = 'verifiee' | 'erreur' | 'non_verifiable' | 'non_factuelle';
/** Statut effectif: `validee` = `non_verifiable` + une validation dont l'empreinte du texte correspond. Jamais `verifiee`. */
export type EffectiveStatus = ClaimStatus | 'validee';

/**
 * Seule fonction qui decide qu'une affirmation est validee. Seul `non_verifiable` se valide: une `erreur` (contredite par des sources) ne l'est jamais,
 * une `verifiee` n'en a pas besoin, une `non_factuelle` n'a pas de question. `hashOk` = l'empreinte stockee correspond au texte actuel.
 */
export function effectiveStatus(status: ClaimStatus, valid: { hashOk: boolean } | undefined): EffectiveStatus {
  return status === 'non_verifiable' && valid?.hashOk === true ? 'validee' : status;
}

/** Une question se pose sur une affirmation verifiee OU validee (jamais sur une erreur ni un non verifiable non valide). */
export const questionEligible = (s: EffectiveStatus): boolean => s === 'verifiee' || s === 'validee';

/** Par qui: l'eleve ou un parent de la famille. */
export type ValidatedBy = 'eleve' | 'parent';

// Limites (par lot de creation de questions). Le cout d'un lot est estime a 0,0014 EUR, 0,003 EUR au plus (docs/VALIDATED-design.md 5).
export const VALIDATION_LOTS_PER_DOC_PER_DAY = 3;
export const VALIDATION_LOTS_PER_STUDENT_PER_DAY = 10;
/** Affirmations validables d'un coup (taille de la requete). */
export const VALIDATION_MAX_CLAIMS = 40;
/** Un lot commence il y a plus de 4 minutes est compte comme echoue (le Lambda dure 2 minutes au plus). */
export const VALIDATION_JOB_STALE_MS = 4 * 60_000;
export type QuestionJobState = 'en_cours' | 'prete' | 'echec';
