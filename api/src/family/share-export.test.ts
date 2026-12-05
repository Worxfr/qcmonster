// S1-P15: la liste des liens dans les exports ne porte ni jeton, ni empreinte, ni identifiant de copie, ni question.
import { describe, expect, it } from 'vitest';
import type { Item } from '../lib/store.js';
import { exportShares } from './share-export.js';

const ref = (k: number, createdAt: string): Item => ({ PK: 'STUDENT#s1', SK: `SHAREREF#${k}`, shareId: 'sh1', hash: 'a'.repeat(64), docId: 'd1', title: `Lien ${k}`, count: 5, createdAt, expiresAt: '2027-01-01T00:00:00Z', famSlot: 1, ttl: 1 });

describe('exportShares', () => {
  it('ne garde que titre, nombre de questions et dates, du plus ancien au plus recent', () => {
    const out = exportShares([ref(2, '2026-12-02T00:00:00Z'), { PK: 'STUDENT#s1', SK: 'PROFILE' }, ref(1, '2026-12-01T00:00:00Z')]);
    expect(out.map((s) => s.title)).toEqual(['Lien 1', 'Lien 2']);
    expect(Object.keys(out[0]).sort()).toEqual(['count', 'createdAt', 'expiresAt', 'title']);
    expect(JSON.stringify(out)).not.toMatch(/aaaa|sh1|d1|famSlot/);
  });
  it('rien a exporter: liste vide', () => {
    expect(exportShares([{ PK: 'STUDENT#s1', SK: 'PROFILE' }])).toEqual([]);
  });
});
