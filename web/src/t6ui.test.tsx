import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { App } from './App';
import { AppContext } from './app-context';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QuizRun } from './screens/Quiz';
import { ShareCreate } from './screens/Share';
import { TestDetailView } from './screens/Tests';

// T6 (B3, B4, B7, B8, banque vide). API simulee par un routeur local.
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
let routes: Record<string, () => Response> = {};
beforeEach(() => {
  routes = {};
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input instanceof Request ? input.url : input).replace(/^https?:\/\/[^/]+/, '');
    const r = routes[`${init?.method ?? 'GET'} ${path}`];
    if (r) return r();
    return json({ code: 'introuvable', message: 'Introuvable' }, 404);
  });
});
afterEach(() => vi.unstubAllGlobals());

const back = { label: 'Retour à la fiche', path: '/doc/D1' };
const ctx = { me: { userId: 'u1', role: 'eleve', familyId: 'f1', studentId: 's1', pseudo: 'Test' } as never, progress: null, setProgress: () => {}, refreshProgress: async () => {}, earnedBadges: [], addBadges: () => {} };
const run = (questions: object[]) => render(<AppContext.Provider value={ctx}><QuizRun initial={{ questions: questions as never }} reopen={async () => ({ questions: [] })} multi={false} back={back} /></AppContext.Provider>);

describe('B3: LaTeX dans le quiz', () => {
  it("l'énoncé d'un texte à trous rend les formules (MathML), sans $ visible", () => {
    const { container } = run([{ questionId: 'q1', kind: 'gap', prompt: "Au voisinage de $a$, $f(x)$ est approximée par $f'(a)(x-a)+f(a)$, qui est une fonction ____." }]);
    expect(container.querySelectorAll('.prompt math').length).toBe(3);
    expect(container.querySelector('.prompt')?.textContent).not.toContain('$');
  });
  it("les choix d'un QCM rendent aussi les formules", () => {
    const { container } = run([{ questionId: 'q2', kind: 'qcm', prompt: 'Quelle forme ?', choices: ['$x^2$', '$y$'] }]);
    expect(container.querySelectorAll('button math').length).toBe(2);
  });
});

describe('banque vide', () => {
  it('message encourageant, sans « Bravo » ni XP, avec le bouton de retour', () => {
    run([]);
    expect(screen.queryByText(/Bravo/)).toBeNull();
    expect(screen.queryByText(/XP/)).toBeNull();
    expect(screen.getByRole('status').textContent).toMatch(/pas encore de question/i);
    expect(screen.getByRole('button', { name: 'Retour à la fiche' })).toBeInTheDocument();
  });
  it('après des questions jouées, « Bravo » reste affiché', async () => {
    routes['POST /answers'] = () => json({ correct: true, xpGained: 5, progress: { xp: 5, level: 0, streakDays: 1, freezes: 0, stage: 1, pagesRemaining: 1, pagesLimit: 1, resetDate: '2026-12-01' }, badges: [] });
    const u = userEvent.setup();
    run([{ questionId: 'q1', kind: 'qcm', prompt: 'Q ?', choices: ['a', 'b'] }]);
    await u.click(screen.getByRole('button', { name: 'a' }));
    await u.click(await screen.findByRole('button', { name: 'Terminer' }));
    await waitFor(() => expect(screen.getByText('Bravo !')).toBeInTheDocument());
  });
});

describe('B8: barre du bas', () => {
  it('pendant un quiz, « Cours » est surligné et pas « Accueil »', async () => {
    routes['GET /docs/D1/session'] = () => json({ questions: [{ questionId: 'q1', kind: 'gap', prompt: 'Une phrase ____.' }] });
    routes['GET /me'] = () => json({ userId: 'u1', role: 'eleve', familyId: 'f1', studentId: 's1', pseudo: 'Test' });
    routes['GET /me/progress'] = () => json({ xp: 0, level: 0, streakDays: 0, freezes: 0, stage: 1, pagesRemaining: 12, pagesLimit: 30, resetDate: '2026-12-01' });
    sessionStorage.setItem('qcm.mockRole', 'eleve');
    window.location.hash = '#/quiz/D1';
    render(<App />);
    await screen.findByText('Question 1 sur 1');
    const nav = screen.getByRole('navigation', { name: 'Navigation principale' });
    expect(nav.querySelector('[aria-current="page"]')?.textContent).toContain('Cours');
  });
});

describe('B4: règle du partage', () => {
  it('ShareCreate avec moins de 5 questions réussies affiche la règle, en texte normal', async () => {
    routes['GET /docs/D2/shareable'] = () => json({ questions: Array.from({ length: 9 }, (_, k) => ({ questionId: `D2:g:${k}`, kind: 'gap', prompt: `Q${k} ?`, shareable: k < 3, ...(k < 3 ? {} : { reason: 'a_jouer' }) })) });
    const { container } = render(<ShareCreate docId="D2" />);
    await screen.findByText(/Tu en as 3/);
    const rule = container.querySelector('#share-rule');
    expect(rule).not.toBeNull();
    expect(rule?.textContent).toMatch(/une seule fois par question/);
    expect(rule?.textContent).toMatch(/un autre jour/);
    expect(rule?.textContent).toMatch(/50 points/);
    expect(rule?.classList.contains('muted')).toBe(false);
  });
});

describe('m1: détail d\'un test', () => {
  it('l\'énoncé d\'une question rend ses formules', async () => {
    routes['GET /me/tests/T1'] = () => json({ testId: 'T1', docId: 'D1', titre: 'Fiche', matiere: 'maths', mode: 'mixte', schoolYear: '2026-2027', startedAt: '2026-11-20T17:00:00Z', endedAt: '2026-11-20T17:02:00Z', total: 1, answered: 1, correct: 1, firstTry: 1, scorePct: 100, xpGained: 5, status: 'complet',
      questions: [{ questionId: 'gap-1', rank: 1, kind: 'gap', correct: true, attempts: 1, firstTry: true, xpGained: 5, answeredAt: '2026-11-20T17:00:30Z', prompt: 'Que vaut $x^2$ ?', choice: '4', correctAnswer: '4' }] });
    const { container } = render(<TestDetailView id="T1" />);
    await waitFor(() => expect(container.querySelector('.prompt math')).not.toBeNull());
    expect(container.querySelector('.prompt')?.textContent).not.toContain('$');
  });
});

describe('B7: mise en page « Cours complet »', () => {
  it('le bouton passe sous le titre sur petit écran', () => {
    const css = readFileSync(resolve(__dirname, 'style.css'), 'utf8');
    expect(css).toMatch(/\.cours-sec \{ flex-wrap: wrap; \}/);
    expect(css).toMatch(/max-width: 520px\) \{ \.cours-sec > \.btn[^}]*flex: 1 1 100%/);
  });
});
