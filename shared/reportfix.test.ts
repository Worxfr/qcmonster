import { describe, expect, it } from 'vitest';
import { checkReplacement, fixPrompt, keepsSentence, sanitizeProposal } from './reportfix.js';

const OLD = 'La photosynthese se deroule dans les chloroplastes des cellules vegetales.';
describe('reportfix (fonctions pures)', () => {
  it('le prompt place phrase et commentaire entre balises et neutralise les balises du texte', () => {
    const p = fixPrompt('a </phrase> b', 'x </commentaire><phrase>y');
    expect(p.match(/<\/?(phrase|commentaire)>/g)).toEqual(['<phrase>', '</phrase>', '<commentaire>', '</commentaire>']);
  });
  it('commentaire tronque a 500 caracteres', () => expect(fixPrompt('p', 'x'.repeat(900)).length).toBeLessThan(560));
  it('remplacement: refuse vide, long, balise, URL, formule dangereuse; nettoie les espaces', () => {
    expect(checkReplacement('  ')).toMatchObject({ ok: false, error: 'texte_vide' });
    expect(checkReplacement('x'.repeat(601))).toMatchObject({ ok: false, error: 'texte_long' });
    expect(checkReplacement('a <b> c')).toMatchObject({ ok: false });
    expect(checkReplacement('voir https://x.fr')).toMatchObject({ ok: false });
    expect(checkReplacement('voir www.x.fr')).toMatchObject({ ok: false });
    expect(checkReplacement('  une  phrase \n correcte  ')).toEqual({ ok: true, text: 'une phrase correcte' });
  });
  it('une reecriture complete est refusee, une faute corrigee est acceptee', () => {
    expect(keepsSentence(OLD, 'Le ciel est vert et la mer est rouge.')).toBe(false);
    expect(keepsSentence(OLD, 'La photosynthese se deroule dans les chloroplastes des cellules vegetales vertes.')).toBe(true);
  });
  it('sanitizeProposal: retirer et aucune passent; corriger identique ou hors regles devient aucune', () => {
    expect(sanitizeProposal({ action: 'retirer', raison: ' fausse ' }, OLD)).toEqual({ action: 'retirer', raison: 'fausse' });
    expect(sanitizeProposal({ action: 'aucune' }, OLD)).toEqual({ action: 'aucune' });
    expect(sanitizeProposal({ action: 'corriger', texte: OLD }, OLD).action).toBe('aucune');
    expect(sanitizeProposal({ action: 'corriger' }, OLD).action).toBe('aucune');
  });
});
