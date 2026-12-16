import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyBankReason } from './empty-bank';
import { shownStatus, validable, validatedClaims, whoWhen } from './validated';

// V1 (docs/VALIDATED-design.md): valider le contenu non vérifié. Drapeau VITE_VALIDATION_ENABLED fermé par défaut. API simulée par un routeur local.
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
type Call = { url: string; method: string; body: unknown };
let calls: Call[] = [];
let routes: Record<string, (c: Call) => Response | undefined> = {};
const T0 = '2026-12-01T10:00:00Z';

const claim = (claimId: string, status: string, text: string, extra: object = {}) => ({ claimId, text, status, aRisque: false, sources: [], ...extra });
const DOC = (extra: object = {}) => ({
  docId: 'D1', title: 'Photosynthèse', subject: 'svt', createdAt: T0, summary: 'Résumé.', questions: [], validatedCount: 1, validableCount: 1,
  claims: [
    claim('01', 'verifiee', 'La Terre tourne autour du Soleil.'),
    claim('02', 'non_verifiable', 'La photosynthèse produit du dioxygène.'),
    claim('03', 'non_verifiable', 'Le chloroplaste contient la chlorophylle.', { validation: { by: 'parent', at: '2026-12-02T10:00:00Z' } }),
    claim('04', 'erreur', 'Le Soleil tourne autour de la Terre.'),
  ],
  ...extra,
});

beforeEach(() => {
  calls = [];
  routes = {};
  vi.resetModules();
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const method = init?.method ?? 'GET';
    const c = { url, method, body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body };
    calls.push(c);
    const path = url.replace(/^https?:\/\/[^/]+/, '');
    const r = routes[`${method} ${path}`]?.(c);
    if (r) return r;
    if (path === '/me') return json({ userId: 'u1', role: 'eleve', familyId: 'f1', studentId: 's1', pseudo: 'Test' });
    if (path === '/me/progress') return json({ xp: 0, level: 0, streakDays: 0, freezes: 0, stage: 1, pagesRemaining: 12, pagesLimit: 30, resetDate: '2026-12-01' });
    return json({ code: 'introuvable', message: 'Introuvable' }, 404);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function app(hash: string, role: 'eleve' | 'parent' = 'eleve') {
  sessionStorage.setItem('qcm.mockRole', role);
  window.location.hash = hash;
  const { App } = await import('./App');
  return render(<App />);
}
const open = () => vi.stubEnv('VITE_VALIDATION_ENABLED', 'true');

describe('règles pures', () => {
  it('seul un non vérifiable avec trace devient « validee »; une erreur ou une vérifiée ne change jamais', () => {
    expect(shownStatus({ status: 'non_verifiable', validation: { by: 'eleve', at: T0 } })).toBe('validee');
    expect(shownStatus({ status: 'non_verifiable' })).toBe('non_verifiable');
    expect(shownStatus({ status: 'verifiee' })).toBe('verifiee');
    expect(shownStatus({ status: 'erreur', validation: { by: 'eleve', at: T0 } })).toBe('erreur');
  });
  it('validable: jamais une erreur ni une vérifiée', () => {
    const d = DOC();
    expect(validable(d.claims as never).map((c) => c.claimId)).toEqual(['02']);
    expect(validatedClaims(d.claims as never).map((c) => c.claimId)).toEqual(['03']);
  });
  it('qui et quand, du point de vue de l\'élève et du parent', () => {
    expect(whoWhen({ by: 'eleve', at: '2026-12-17T10:00:00Z' }, 'eleve')).toMatch(/^Validé par toi, le 17 déc/);
    expect(whoWhen({ by: 'parent', at: '2026-12-17T10:00:00Z' }, 'eleve')).toMatch(/^Validé par un parent/);
    expect(whoWhen({ by: 'eleve', at: '2026-12-17T10:00:00Z' }, 'parent')).toMatch(/^Validé par l'élève/);
  });
  it('banque vide: le message d\'origine pour le non validé; une validation lève le message; invitation à valider', () => {
    const nv = [{ text: 'Une phrase.', status: 'non_verifiable' as const }];
    expect(emptyBankReason(nv)).toMatch(/Rien dans cette fiche n'a pu être vérifié/);
    expect(emptyBankReason(nv, true)).toMatch(/Tu peux valider/);
    expect(emptyBankReason([{ ...nv[0], validation: { by: 'eleve', at: T0 } }])).toBeUndefined();
  });
});

describe('drapeau du site fermé (défaut)', () => {
  it('fiche: aucune section « À valider », aucune pastille de validation', async () => {
    routes['GET /docs/D1'] = () => json(DOC());
    await app('#/doc/D1');
    expect(await screen.findByRole('button', { name: /S'entraîner/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /À valider/ })).toBeNull();
    expect(calls.some((c) => /validat|validated/.test(c.url))).toBe(false);
  });
  it('la route parent #/valider/D1 ne s\'ouvre pas', async () => {
    routes['GET /me'] = () => json({ userId: 'p1', role: 'parent', familyId: 'f1' });
    await app('#/valider/D1', 'parent');
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/me'))).toBe(true));
    expect(calls.some((c) => c.url.includes('/docs/D1'))).toBe(false);
  });
});

describe('élève, drapeau ouvert', () => {
  it('la section liste les non vérifiées à valider (jamais l\'erreur ni la vérifiée) et ce qui est déjà validé, avec une pastille distincte', async () => {
    open();
    routes['GET /docs/D1'] = () => json(DOC());
    await app('#/doc/D1');
    const sec = (await screen.findByRole('heading', { name: /À valider/ })).closest('section') as HTMLElement;
    expect(within(sec).getByText(/La photosynthèse produit du dioxygène/)).toBeInTheDocument();
    expect(within(sec).queryByText(/Le Soleil tourne autour de la Terre/)).toBeNull();
    expect(within(sec).queryByText(/La Terre tourne autour du Soleil/)).toBeNull();
    expect(within(sec).getByText('Validé, non vérifié')).toBeInTheDocument();
    expect(within(sec).getByText(/Validé par un parent, le 2 déc/)).toBeInTheDocument();
    expect(within(sec).getByText(/Aucune source n'a confirmé ce fait/)).toBeInTheDocument();
    expect(within(sec).queryByText('Vérifié')).toBeNull(); // jamais le libellé de « Vérifié »
  });

  it('Valider une affirmation: PUT avec son numéro, puis la fiche est relue', async () => {
    open();
    let validated = false;
    routes['GET /docs/D1'] = () => json(validated ? DOC({ validableCount: 0, claims: DOC().claims.map((c) => (c.claimId === '02' ? { ...c, validation: { by: 'eleve', at: '2026-12-03T10:00:00Z' } } : c)) }) : DOC());
    routes['PUT /docs/D1/claims/validation'] = () => { validated = true; return json({ validated: 1, skipped: [], questions: 'aucune' }); };
    await app('#/doc/D1');
    const sec = (await screen.findByRole('heading', { name: /À valider/ })).closest('section') as HTMLElement;
    await userEvent.click(within(sec).getByRole('button', { name: /^Valider/ }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ claimIds: ['02'] }));
    expect(await screen.findAllByText(/Validé par toi/)).toHaveLength(1);
  });

  it('« Tout valider » demande une confirmation avant d\'écrire', async () => {
    open();
    routes['GET /docs/D1'] = () => json(DOC({ claims: [claim('02', 'non_verifiable', 'Phrase A.'), claim('03', 'non_verifiable', 'Phrase B.')], validatedCount: 0, validableCount: 2 }));
    routes['PUT /docs/D1/claims/validation'] = () => json({ validated: 2, skipped: [], questions: 'en_cours' });
    await app('#/doc/D1');
    await userEvent.click(await screen.findByRole('button', { name: /Tout valider \(2\)/ }));
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    expect(screen.getByText(/Tu confirmes que ces 2 affirmations sont justes d'après ton cours/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Non, relire/ }));
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    await userEvent.click(await screen.findByRole('button', { name: /Tout valider \(2\)/ }));
    await userEvent.click(screen.getByRole('button', { name: /Oui, tout valider/ }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ all: true }));
  });

  it('Annuler la validation: DELETE avec son numéro', async () => {
    open();
    routes['GET /docs/D1'] = () => json(DOC());
    routes['DELETE /docs/D1/claims/validation'] = () => json({ removed: 1 });
    await app('#/doc/D1');
    await userEvent.click(await screen.findByRole('button', { name: /Annuler la validation/ }));
    await waitFor(() => expect(calls.find((c) => c.method === 'DELETE')?.body).toEqual({ claimIds: ['03'] }));
  });

  it('un lot de questions en cours est annoncé; un échec propose de réessayer; un plafond est expliqué', async () => {
    open();
    routes['GET /docs/D1'] = () => json(DOC({ questionJob: 'echec' }));
    routes['POST /docs/D1/validated-questions'] = () => json({ code: 'plafond_validation', message: "Tu as déjà demandé assez de questions aujourd'hui, reviens demain" }, 429);
    await app('#/doc/D1');
    expect(await screen.findByText(/n'ont pas pu être créées/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Créer les questions/ }));
    expect(await screen.findByText(/reviens demain/)).toBeInTheDocument();
  });
});

describe('parent, drapeau ouvert', () => {
  it('la page de validation d\'une fiche: texte à valider, validation par le parent, rien d\'autre', async () => {
    open();
    routes['GET /me'] = () => json({ userId: 'p1', role: 'parent', familyId: 'f1' });
    routes['GET /docs/D1'] = () => json(DOC({ claims: DOC().claims.map((c) => (c.claimId === '03' ? { ...c, validation: { by: 'eleve', at: '2026-12-02T10:00:00Z' } } : c)) }));
    routes['PUT /docs/D1/claims/validation'] = () => json({ validated: 1, skipped: [], questions: 'aucune' });
    await app('#/valider/D1', 'parent');
    expect(await screen.findByText(/L'élève verra que c'est validé par un parent/)).toBeInTheDocument();
    expect(screen.getByText(/Validé par l'élève/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Valider/ }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ claimIds: ['02'] }));
  });
});
