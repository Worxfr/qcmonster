// #169: aides de l'ecran « Signalements » du parent (fonctions pures). Messages d'erreur propres a l'ecran: le catalogue d'erreurs general n'est pas touche ici.
import { ApiError } from './api';
import { errMsg } from './hooks';

export type DiffPart = { text: string; kind: 'same' | 'add' | 'del' };
const words = (s: string) => s.split(/(\s+)/).filter((w) => w !== '');

/** Difference mot a mot (plus longue sous-suite commune): les mots ajoutes ou retires sont marques, jamais seulement par la couleur (le composant ajoute souligne et barre). */
export function wordDiff(before: string, after: string): DiffPart[] {
  const a = words(before);
  const b = words(after);
  const n = a.length;
  const m = b.length;
  const t: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out: DiffPart[] = [];
  const push = (kind: DiffPart['kind'], text: string) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { push('same', a[i]); i++; j++; }
    else if (t[i + 1][j] >= t[i][j + 1]) push('del', a[i++]);
    else push('add', b[j++]);
  }
  while (i < n) push('del', a[i++]);
  while (j < m) push('add', b[j++]);
  return out;
}

/** Le texte propose est-il acceptable avant l'envoi? (le serveur refait ces controles) */
export const TEXT_MIN = 3;
export const TEXT_MAX = 600;
export const textOk = (t: string): boolean => t.trim().length >= TEXT_MIN && t.trim().length <= TEXT_MAX;

/** Messages constants par code (jamais le texte d'une phrase). */
export function fixError(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.code) {
      case 'phrase_modifiee': return 'La phrase a changé depuis que tu l’as vue. Recharge la page pour la relire.';
      case 'phrase_introuvable': return 'Cette phrase n’existe plus dans le cours : elle a déjà été corrigée ou retirée.';
      case 'modification_impossible': return `${e.message}. Essaie plutôt de corriger la phrase.`;
      case 'plafond_revisions': return 'Trop de modifications pour ce cours aujourd’hui. Réessaie demain.';
      case 'plafond_propositions': return 'Trop de propositions automatiques aujourd’hui. Tu peux écrire la correction toi-même.';
      case 'budget_epuise': return 'Le service est en pause pour le moment. Réessaie plus tard.';
      case 'etat_invalide': return e.message || 'Une autre opération est en cours. Réessaie dans un instant.';
    }
    if (e.status === 404) return 'Cette fonction n’est pas ouverte pour le moment.';
  }
  return errMsg(e);
}
