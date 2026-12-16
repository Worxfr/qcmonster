import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { fixError, textOk, wordDiff } from './reportfix';

describe('wordDiff', () => {
  it('marque le mot ajoute et recompose les deux textes', () => {
    const d = wordDiff('Elle se deroule dans les chloroplastes.', 'Elle se deroule dans les grands chloroplastes.');
    expect(d.filter((p) => p.kind === 'add').map((p) => p.text.trim()).join('')).toBe('grands');
    expect(d.filter((p) => p.kind !== 'add').map((p) => p.text).join('')).toBe('Elle se deroule dans les chloroplastes.');
    expect(d.filter((p) => p.kind !== 'del').map((p) => p.text).join('')).toBe('Elle se deroule dans les grands chloroplastes.');
  });
  it('mot remplace: un retrait et un ajout; textes identiques: aucune marque', () => {
    expect(wordDiff('a b c', 'a x c').filter((p) => p.kind !== 'same').map((p) => `${p.kind}:${p.text.trim()}`).sort()).toEqual(['add:x', 'del:b']);
    expect(wordDiff('a b', 'a b').every((p) => p.kind === 'same')).toBe(true);
  });
});
describe('textOk et fixError', () => {
  it('bornes du texte', () => {
    expect(textOk('  ab ')).toBe(false);
    expect(textOk('abc')).toBe(true);
    expect(textOk('x'.repeat(601))).toBe(false);
  });
  it('messages par code, sans texte de cours', () => {
    expect(fixError(new ApiError(409, 'phrase_modifiee', 'x'))).toMatch(/a changé/);
    expect(fixError(new ApiError(409, 'modification_impossible', 'Il faut garder au moins 40 mots'))).toMatch(/40 mots.*corriger/);
    expect(fixError(new ApiError(404, 'introuvable', 'x'))).toMatch(/pas ouverte/);
  });
});
