import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NewVersionNotice, UpdatePrompt } from './components/UpdateBanner';

const entry = (version: string) => ({ version, date: '2026-12-20', eleves: [`Nouveau pour toi ${version}`], parents: [`Nouveau pour les parents ${version}`], release: false });
const live = (body: string, type = 'application/json') => vi.stubGlobal('fetch', async () => new Response(body, { status: 200, headers: { 'content-type': type } }));
afterEach(() => vi.unstubAllGlobals());

describe('bandeau « Nouvelle version »', () => {
  it('propose les nouveautes plus recentes que la version en cours, sans recharger tant qu\'on ne clique pas', async () => {
    live(JSON.stringify({ releases: [entry('0.3.0'), entry('0.2.0')] }));
    const apply = vi.fn();
    render(<UpdatePrompt apply={apply} current="0.2.0" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Voir les nouveautés' }));
    const dlg = screen.getByRole('dialog', { name: 'Ce qui change' });
    expect(dlg).toHaveTextContent('Nouveau pour toi 0.3.0');
    expect(dlg).not.toHaveTextContent('0.2.0'); // la version deja installee n'est pas reannoncee
    expect(apply).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Plus tard' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(apply).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Recharger' }));
    expect(apply).toHaveBeenCalledTimes(1);
  });
  it('« Recharger » de la fenetre applique la mise a jour', async () => {
    live(JSON.stringify({ releases: [entry('0.3.0')] }));
    const apply = vi.fn();
    render(<UpdatePrompt apply={apply} current="0.2.0" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Voir les nouveautés' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Recharger' }));
    expect(apply).toHaveBeenCalledTimes(1);
  });
  it('pas de bouton quand la version n\'a pas change (fusion sans nouvelle release)', async () => {
    live(JSON.stringify({ releases: [entry('0.2.0')] }));
    render(<UpdatePrompt apply={() => undefined} current="0.2.0" />);
    await screen.findByRole('button', { name: 'Recharger' });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('button', { name: 'Voir les nouveautés' })).toBeNull();
  });
  it('pas de bouton si la reponse est le index.html du fallback SPA ou une panne', async () => {
    live('<!doctype html><html></html>', 'text/html');
    const { unmount } = render(<UpdatePrompt apply={() => undefined} current="0.2.0" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('button', { name: 'Voir les nouveautés' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Recharger' })).toBeInTheDocument();
    unmount();
    vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); });
    render(<UpdatePrompt apply={() => undefined} current="0.2.0" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('button', { name: 'Voir les nouveautés' })).toBeNull();
  });
});

describe('message apres rechargement', () => {
  it('apparait une fois quand la version a monte, mene aux nouveautes et se ferme', async () => {
    localStorage.setItem('qcm.release.seen', '0.1.0');
    const { unmount } = render(<NewVersionNotice />);
    const link = await screen.findByRole('link', { name: 'Voir les nouveautés' });
    expect(link).toHaveAttribute('href', '#/nouveautes');
    await userEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByRole('status')).toBeNull();
    unmount();
    render(<NewVersionNotice />);
    expect(screen.queryByRole('status')).toBeNull();
  });
  it('rien au tout premier lancement', () => {
    render(<NewVersionNotice />);
    expect(screen.queryByRole('status')).toBeNull();
    expect(localStorage.getItem('qcm.release.seen')).not.toBeNull();
  });
});
