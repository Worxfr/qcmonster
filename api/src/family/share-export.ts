// S1-P15: les liens de partage d'un eleve dans ses exports (acces et portabilite). Lu dans la partition STUDENT# deja lue par l'export:
// `SHAREREF#<k>` porte titre, nombre de questions et dates. Jamais de jeton, d'empreinte, de copie ni de question.
// shortcut: ni `state` ni `reads` (ils sont dans la copie `SHARE#`, que les roles d'export ne lisent pas); a ajouter avec un droit Query sur SHARE#* si le proprietaire le veut.
import type { Item } from '../lib/store.js';

export function exportShares(part: Item[]): { title: string; count: number; createdAt: string; expiresAt: string }[] {
  return part
    .filter((i) => /^SHAREREF#[1-9][0-9]*$/.test(i.SK))
    .map((r) => ({ title: String(r.title ?? ''), count: Number(r.count ?? 0), createdAt: String(r.createdAt ?? ''), expiresAt: String(r.expiresAt ?? '') }))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
