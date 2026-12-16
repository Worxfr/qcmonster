import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, SESSION_ENDED, api, uploadScan } from './api';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ErrorBox } from './components/ui';
import { describeError } from './errors';
import { errMsg } from './hooks';

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('ErrorBox', () => {
  it('montre le code et les 8 premiers caracteres de l\'identifiant de requete, discretement', () => {
    const m = errMsg(new ApiError(500, 'erreur_interne', 'Erreur interne', undefined, 'AbCd1234EfGh='));
    render(<ErrorBox message={m} />);
    expect(screen.getByRole('alert')).toHaveTextContent(m);
    expect(screen.getByText('QCM-SRV-01 · abcd1234')).toBeInTheDocument();
  });
  it('un message qui ne vient pas du catalogue n\'a pas de code', () => {
    render(<ErrorBox message="Tu as déjà un dossier avec ce nom." />);
    expect(screen.queryByText(/QCM-/)).toBeNull();
  });
  it('plein ecran: toujours une issue (Retour a l\'accueil), Reessayer si possible, Se reconnecter si la session est finie', async () => {
    const retry = vi.fn();
    const net = errMsg(new TypeError('Failed to fetch'));
    const { unmount } = render(<ErrorBox message={net} full onRetry={retry} />);
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(retry).toHaveBeenCalledOnce();
    expect(screen.getByRole('link', { name: "Retour à l'accueil" })).toHaveAttribute('href', '#/');
    unmount();
    render(<ErrorBox message={errMsg(new ApiError(401, 'erreur', 'x'))} full onRetry={retry} />);
    expect(screen.getByRole('button', { name: 'Se reconnecter' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Réessayer' })).toBeNull();
  });
  it('sans onRetry, pas de bouton Reessayer qui ne ferait rien; l\'accueil reste', () => {
    render(<ErrorBox message={errMsg(new ApiError(404, 'introuvable', 'Introuvable'))} full />);
    expect(screen.queryByRole('button', { name: 'Réessayer' })).toBeNull();
    expect(screen.getByRole('link', { name: "Retour à l'accueil" })).toBeInTheDocument();
  });
});

describe('ErrorBoundary', () => {
  it('une exception de rendu donne QCM-APP-01 avec Recharger et Accueil, sans le texte de l\'exception', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Boom = () => {
      throw new Error('SECRET interne');
    };
    render(<ErrorBoundary><Boom /></ErrorBoundary>);
    spy.mockRestore();
    expect(screen.getByRole('alert')).toHaveTextContent('Oups');
    expect(screen.queryByText(/SECRET/)).toBeNull();
    expect(screen.getByText('QCM-APP-01')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Recharger la page' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: "Retour à l'accueil" })).toBeInTheDocument();
  });
  it('sans erreur, les enfants s\'affichent', () => {
    render(<ErrorBoundary><p>bonjour</p></ErrorBoundary>);
    expect(screen.getByText('bonjour')).toBeInTheDocument();
  });
});

describe('session et envoi de photo', () => {
  it('une reponse 401 de l\'API marque la session comme terminee', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 401 }));
    await expect(api.me()).rejects.toMatchObject({ status: 401 });
    expect(sessionStorage.getItem(SESSION_ENDED)).toBe('1');
  });
  it('coupure ou refus pendant l\'envoi d\'une photo: QCM-NET-02', async () => {
    vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); });
    const e1 = await uploadScan({ url: 'https://s3.example.invalid', fields: {} }, new Blob(['x'])).catch((e) => e);
    expect(describeError(e1).code).toBe('QCM-NET-02');
    vi.stubGlobal('fetch', async () => new Response('', { status: 403 }));
    const e2 = await uploadScan({ url: 'https://s3.example.invalid', fields: {} }, new Blob(['x'])).catch((e) => e);
    expect(describeError(e2).code).toBe('QCM-NET-02');
    expect(describeError(e2).message).not.toContain('403');
  });
});
