import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Ecran de connexion hors mode simule (modele: id1-login.test.tsx).
vi.mock('./env', () => ({ MOCK_AUTH: false, CONFIG_ERROR: null, COGNITO_POOL_ID: 'eu-west-3_x', COGNITO_CLIENT_ID: 'web', COGNITO_SIGNUP_CLIENT_ID: '', SIGNUP_ENABLED: false, API_URL: 'http://x.invalid' }));
const signIn = vi.fn();
vi.mock('./auth', () => ({ signIn: (...a: unknown[]) => signIn(...a), mockSignIn: vi.fn(), mockAdminSignIn: vi.fn(), signOut: vi.fn() }));
const { Login } = await import('./screens/Login');
const { SESSION_ENDED } = await import('./api');
const userEvent = (await import('@testing-library/user-event')).default;

beforeEach(() => { sessionStorage.clear(); signIn.mockReset(); });

describe('connexion: erreurs', () => {
  it('une session terminee (401) est dite une fois sur l\'ecran de connexion', () => {
    sessionStorage.setItem(SESSION_ENDED, '1');
    const { unmount } = render(<Login onDone={() => undefined} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Ta session est terminée');
    expect(sessionStorage.getItem(SESSION_ENDED)).toBeNull();
    unmount();
    render(<Login onDone={() => undefined} />);
    expect(screen.queryByText(/session est terminée/)).toBeNull();
  });
  it('mauvais mot de passe Cognito: message francais et code QCM-CON-01, pas le texte anglais', async () => {
    signIn.mockRejectedValue(Object.assign(new Error('Incorrect username or password.'), { name: 'NotAuthorizedException' }));
    render(<Login onDone={() => undefined} />);
    await userEvent.type(screen.getByLabelText(/Identifiant ou e-mail/), 'lila-7k2fm');
    await userEvent.type(screen.getByLabelText(/Mot de passe/), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("L'identifiant ou le mot de passe n'est pas bon.");
    expect(screen.queryByText(/Incorrect/)).toBeNull();
    expect(screen.getByText('QCM-CON-01')).toBeInTheDocument();
  });
});
