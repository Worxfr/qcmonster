import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./env', async (orig) => ({ ...(await orig<typeof import('./env')>()), BUGREPORT_ENABLED: true }));
vi.stubGlobal('__APP_VERSION__', 'abc1234');
const { ReportProblem } = await import('./components/ReportProblem');
const { ErrorBox } = await import('./components/ui');
const { errMsg } = await import('./hooks');
const { ApiError } = await import('./api');
const { Admin } = await import('./screens/Admin');

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
let sent: { url: string; body: Record<string, unknown> }[] = [];
let reply: () => Response;
beforeEach(() => {
  sent = [];
  reply = () => json({ ref: 'r-9f3k2a' }, 201);
  sessionStorage.setItem('qcm.mockRole', 'eleve');
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input).replace(/^https?:\/\/[^/]+/, '');
    if (init?.method === 'POST') sent.push({ url, body: JSON.parse(String(init.body)) });
    return reply();
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('Signaler un probleme', () => {
  it('envoie le contexte minimal et le commentaire, puis montre la reference', async () => {
    window.location.hash = '#/cours/01JEXAMPLE0DOC0000000000AA';
    const msg = errMsg(new ApiError(500, 'erreur_interne', 'Erreur interne', undefined, 'AbCd1234EfGh='));
    render(<ErrorBox message={msg} full />);
    await userEvent.click(screen.getByRole('button', { name: 'Signaler un problème' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/Jamais tes photos, tes cours ni tes réponses/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Dis-nous ce qui s'est passé/), 'le bouton ne répond pas');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
    expect(await screen.findByText('r-9f3k2a')).toBeInTheDocument();
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe('/me/bug-reports');
    expect(Object.keys(sent[0].body).sort()).toEqual(['appVersion', 'at', 'browser', 'comment', 'errorCode', 'requestId', 'screen', 'status']);
    expect(sent[0].body).toMatchObject({ errorCode: 'QCM-SRV-01', status: 500, requestId: 'AbCd1234EfGh=', screen: '/cours/:id', appVersion: 'abc1234', comment: 'le bouton ne répond pas' });
  });
  it('un echec d\'envoi garde le texte et dit de reessayer; le plafond du jour est dit tel quel', async () => {
    render(<ReportProblem />);
    await userEvent.click(screen.getByRole('button', { name: 'Signaler un problème' }));
    await userEvent.type(screen.getByRole('textbox'), 'mon texte');
    reply = () => { throw new TypeError('Failed to fetch'); };
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Je n'ai pas pu envoyer");
    expect(screen.getByRole('textbox')).toHaveValue('mon texte');
    reply = () => json({ code: 'plafond_signalements', message: 'x' }, 429);
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('plusieurs signalements'));
  });
  it('Echap ferme la feuille et rend le focus au bouton', async () => {
    render(<ReportProblem />);
    const open = screen.getByRole('button', { name: 'Signaler un problème' });
    await userEvent.click(open);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(open).toHaveFocus();
  });
  it('un code sans action « report » (session terminee) n\'offre pas le bouton', () => {
    render(<ErrorBox message={errMsg(new ApiError(401, 'erreur', 'x'))} full />);
    expect(screen.queryByRole('button', { name: 'Signaler un problème' })).toBeNull();
  });
});

describe('administration: liste des signalements', () => {
  it('affiche les signalements du jour', async () => {
    reply = () => json({ day: '2026-12-16', items: [{ ref: 'r-9f3k2a', at: '2026-12-16T20:01:00.000Z', role: 'eleve', errorCode: 'QCM-NET-01', screen: '/cours/:id', appVersion: '047a9ca', browser: 'Chrome Android', comment: 'ça plante' }] });
    sessionStorage.setItem('qcm.mockRole', 'parent');
    sessionStorage.setItem('qcm.mockAdmin', '1');
    window.location.hash = '#/admin';
    render(<Admin />);
    await userEvent.click(await screen.findByRole('button', { name: 'Voir les signalements' }));
    expect(await screen.findByText('r-9f3k2a')).toBeInTheDocument();
    expect(screen.getByText('ça plante')).toBeInTheDocument();
  });
});
