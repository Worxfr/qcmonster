import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { NET } from './errors';
import { errMsg } from './hooks';

const NETWORK_MSG = NET.message as string;

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
const ME = { userId: 'u1', role: 'eleve', familyId: 'f1', studentId: 's1', pseudo: 'Test' };
const PROGRESS = { xp: 0, level: 0, streakDays: 0, freezes: 0, stage: 1, pagesRemaining: 5, pagesLimit: 10, resetDate: '2026-12-01' };

beforeEach(() => sessionStorage.setItem('qcm.mockRole', 'eleve'));
afterEach(() => vi.unstubAllGlobals());

describe('erreur réseau (« Failed to fetch » brut du navigateur)', () => {
  it('errMsg traduit les messages bruts des navigateurs et garde les autres', () => {
    for (const raw of ['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.']) expect(errMsg(new TypeError(raw))).toBe(NETWORK_MSG);
    expect(errMsg(new Error('Envoi impossible (403)'))).not.toContain('403');
  });

  it('profil injoignable: message français et bouton Réessayer qui recharge le profil', async () => {
    let down = true;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input).replace(/^https?:\/\/[^/]+/, '');
      if (url === '/me') { if (down) throw new TypeError('Failed to fetch'); return json(ME); }
      if (url === '/me/progress') return json(PROGRESS);
      return json({});
    });
    window.location.hash = '#/scan';
    render(<App />);
    expect(await screen.findByText(NETWORK_MSG)).toBeTruthy();
    expect(screen.queryByText('Failed to fetch')).toBeNull();
    expect(screen.getByRole('button', { name: 'Se déconnecter' })).toBeTruthy();
    down = false;
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    await waitFor(() => expect(screen.queryByText(NETWORK_MSG)).toBeNull());
    expect(await screen.findByLabelText("Prendre une photo avec l'appareil")).toBeTruthy();
  });
});
