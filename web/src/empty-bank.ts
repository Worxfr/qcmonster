import type { Claim } from './types';

/** Une affirmation est une formule si elle contient un signe d'egalite, du LaTeX ou un symbole de calcul. shortcut: heuristique de caracteres, sans analyse. */
const isFormula = (text: string): boolean => /[=$√∫∑π×÷≤≥²³]|\blim\b|\\[a-z]+/i.test(text);

/**
 * Pourquoi une fiche sans question n'en a pas. Les questions ne portent que sur des affirmations VERIFIEES dans des sources: une fiche sans aucune
 * affirmation verifiee n'en a donc pas. `undefined` quand la raison n'est pas celle-la (on garde le message general).
 */
export function emptyBankReason(claims: Pick<Claim, 'text' | 'status'>[]): string | undefined {
  const facts = claims.filter((c) => c.status !== 'non_factuelle');
  if (facts.some((c) => c.status === 'verifiee')) return undefined;
  const formulas = facts.filter((c) => isFormula(c.text)).length;
  // « que des formules » seulement si (presque) toutes le sont; une majorite: « surtout »; sinon le message general.
  if (facts.length > 0 && formulas * 10 >= facts.length * 9) {
    return 'Cette fiche ne contient que des formules, impossible de les vérifier dans des sources : on ne pose pas de question dessus, pour ne jamais te donner une réponse fausse.';
  }
  if (facts.length > 0 && formulas * 2 > facts.length) {
    return "Cette fiche contient surtout des formules, impossibles à vérifier dans des sources, et le reste n'a pas pu être vérifié non plus : on ne pose pas de question dessus, pour ne jamais te donner une réponse fausse.";
  }
  return "Rien dans cette fiche n'a pu être vérifié dans des sources : on ne pose pas de question dessus, pour ne jamais te donner une réponse fausse.";
}
