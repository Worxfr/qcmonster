// V1 (docs/VALIDATED-design.md): libelles et regles du statut « non verifie mais valide ». Un statut distinct de « Vérifié », jamais confondu avec lui.
import type { Claim } from './types';

export const VALIDATED_LABEL = 'Validé, non vérifié';
export const VALIDATED_NOTE = "Aucune source n'a confirmé ce fait.";

/** Statut d'affichage: `validee` = `non_verifiable` avec une trace de validation (le statut du contrat ne change pas). */
export type ShownStatus = Claim['status'] | 'validee';
export const shownStatus = (c: Pick<Claim, 'status' | 'validation'>): ShownStatus => (c.status === 'non_verifiable' && c.validation ? 'validee' : c.status);

/** « Validé par toi, le 17 déc. » (vue de l'élève) ou « Validé par un parent » / « Validé par l'élève » (vue du parent). */
export function whoWhen(v: NonNullable<Claim['validation']>, viewer: 'eleve' | 'parent'): string {
  const who = v.by === 'parent' ? (viewer === 'parent' ? 'toi' : 'un parent') : viewer === 'parent' ? "l'élève" : 'toi';
  const d = new Date(v.at);
  const day = Number.isNaN(d.getTime()) ? '' : `, le ${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'Europe/Paris' })}`;
  return `Validé par ${who}${day}`;
}

/** Affirmations que l'on peut proposer à la validation: non vérifiables et pas encore validées. Jamais une erreur. */
export const validable = (claims: Claim[]): Claim[] => claims.filter((c) => c.status === 'non_verifiable' && !c.validation);
export const validatedClaims = (claims: Claim[]): Claim[] => claims.filter((c) => c.status === 'non_verifiable' && !!c.validation);
