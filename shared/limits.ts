// Interrupteur UNIQUE des limites d'usage et des plafonds de cout, DEV SEULEMENT (demande du propriétaire, 2026-12-12).
// CDK `-c limits=off` (deploy-dev seulement) pose QCM_LIMITS_DISABLED=true sur les fonctions. Par defaut: limites actives.
// Garde en profondeur: meme si la variable arrivait en prod, `limitsOff` reste faux hors dev. La synthese prod avec limits=off est une erreur (infra/bin/app.ts).
// Retour arriere: retirer `-c limits=off` du job deploy-dev (.github/workflows/deploy.yml).
// Ne desactive PAS: le suivi du cout (compteur COST#, metrique, alarme, e-mail), les bornes techniques (taille, longueur, debit API Gateway, jeton) ni les regles de score du jeu.

export const LIMITS_ENV_VAR = 'QCM_LIMITS_DISABLED';

/** Vrai seulement si l'environnement est `dev` ET la variable vaut exactement `true`. `env` absent: lit QCM_ENV. */
export function limitsOff(env?: string): boolean {
  return (env ?? process.env.QCM_ENV) === 'dev' && process.env[LIMITS_ENV_VAR] === 'true';
}

/** Plafond en euros qui ne bloque jamais en pratique (valeur finie: les calculs de budget en centimes restent des nombres). */
export const UNLIMITED_EUR = 100_000;
/** `cap` tel quel, ou `UNLIMITED_EUR` quand les limites sont coupees (dev). */
export const capOrUnlimited = (cap: number, env?: string): number => (limitsOff(env) ? UNLIMITED_EUR : cap);
