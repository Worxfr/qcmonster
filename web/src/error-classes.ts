// Classes d'erreur sans dependance: importees par auth.ts et errors.ts (evite un cycle auth -> errors -> api -> auth).
export class AuthFlowError extends Error {}

/** Erreur lancee expres avec un texte deja ecrit pour l'eleve: ce texte est montre tel quel (code QCM-APP-03). */
export class FriendlyError extends Error {}
