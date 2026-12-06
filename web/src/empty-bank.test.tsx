import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppContext, type AppState } from './app-context';
import { emptyBankReason } from './empty-bank';
import type { Me } from './types';

const claim = (text: string, status: 'verifiee' | 'erreur' | 'non_verifiable' | 'non_factuelle') => ({ text, status });
const api = vi.hoisted(() => ({ session: vi.fn(), doc: vi.fn() }));
vi.mock('./api', async (orig) => ({ ...(await orig<typeof import('./api')>()), api }));

describe('emptyBankReason', () => {
  it('que des formules non vérifiables: le dit', () => {
    expect(emptyBankReason([claim("La dérivée de v(x)=5x-2 est v'(x)=5.", 'non_verifiable'), claim("Pour tout a > 0, $g'(a) = 1/(2\\sqrt{a})$.", 'non_verifiable')])).toMatch(/que des formules/);
  });
  it('fiche mixte: jamais « que des formules »', () => {
    const half = emptyBankReason([claim('x = 1', 'non_verifiable'), claim("Le franc germinal date de 1803.", 'non_verifiable')]);
    expect(half).toMatch(/Rien dans cette fiche/);
    expect(half).not.toMatch(/que des formules/);
    const most = emptyBankReason([claim('x = 1', 'non_verifiable'), claim('y = 2', 'non_verifiable'), claim('z = 3', 'non_verifiable'), claim('Le franc germinal date de 1803.', 'non_verifiable')]);
    expect(most).toMatch(/surtout des formules/);
    expect(most).not.toMatch(/que des formules/);
  });
  it('du texte non vérifié: message général sur la vérification', () => {
    const r = emptyBankReason([claim('Le franc germinal date de 1803.', 'non_verifiable')]);
    expect(r).toMatch(/Rien dans cette fiche/);
    expect(r).not.toMatch(/formules/);
  });
  it('une affirmation vérifiée: pas de raison à donner (la cause est ailleurs)', () => {
    expect(emptyBankReason([claim('x = 1', 'non_verifiable'), claim('Paris est en France.', 'verifiee')])).toBeUndefined();
  });
});

describe('Quiz sans question', () => {
  beforeEach(() => vi.clearAllMocks());
  it("affiche pourquoi une fiche de formules n'a pas de question", async () => {
    const { Quiz } = await import('./screens/Quiz');
    api.session.mockResolvedValue({ questions: [], available: 0, short: true });
    api.doc.mockResolvedValue({ claims: [claim('f(x)=x^2', 'non_verifiable')] });
    const app = { me: {} as Me, progress: null, setProgress: vi.fn(), refreshProgress: vi.fn(), earnedBadges: [], addBadges: vi.fn() } as AppState;
    render(
      <AppContext.Provider value={app}>
        <Quiz docId="D1" />
      </AppContext.Provider>,
    );
    await waitFor(() => expect(screen.getByText(/ne contient que des formules/)).toBeTruthy());
  });
});
