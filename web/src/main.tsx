import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SHARE_ENABLED } from './env';
import { dropShareFragment, isSharePath } from './share';
import '@fontsource/nunito/latin-600.css';
import '@fontsource/nunito/latin-700.css';
import '@fontsource/nunito/latin-800.css';
import '@fontsource/nunito/latin-900.css';
import './style.css';
import './screens/confirm/confirm.css';
import './screens/exo.css';
import './screens/share.css';
import './design3.css';
import './design3-screens.css';
import './design3-fixes.css';
import './validated.css';

// Page publique d'un QCM partage (/p#t=...): rendue SANS charger App ni auth.ts (aucun appel Cognito, aucun /me). Fermee par defaut.
async function start() {
  const root = createRoot(document.getElementById('root')!);
  if (SHARE_ENABLED && isSharePath()) {
    const { SharePublic } = await import('./screens/SharePublic');
    root.render(<StrictMode><SharePublic /></StrictMode>);
    return;
  }
  dropShareFragment();
  const { App } = await import('./App');
  const { NewVersionNotice, UpdateBanner } = await import('./components/UpdateBanner'); // hors page publique du partage: elle ne charge ni notes ni bandeau
  root.render(
    <StrictMode>
      <UpdateBanner />
      <NewVersionNotice />
      <ErrorBoundary><App /></ErrorBoundary>
    </StrictMode>,
  );
}
void start();
