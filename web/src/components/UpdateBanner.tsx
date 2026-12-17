import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RELEASE_VERSION, fetchLiveNotes, newerThan, takeNewVersionNotice, type ReleaseEntry } from '../release';
import { ReleaseList } from '../screens/Nouveautes';

const CHECK_EVERY_MS = 60 * 60 * 1000;

/**
 * Bandeau « Nouvelle version » (mode PWA `prompt`): le nouveau service worker attend, et la page ne se recharge qu'au clic,
 * pour ne jamais couper un envoi de photo en cours. Hors build de production (dev, tests) rien n'est enregistre.
 * Une verification de mise a jour a lieu au retour sur l'onglet et toutes les heures (sinon le navigateur ne verifie qu'a la navigation).
 */
export function UpdateBanner() {
  const [apply, setApply] = useState<null | (() => void)>(null);

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    let stop = () => {};
    void import('virtual:pwa-register').then(({ registerSW }) => {
      let reg: ServiceWorkerRegistration | undefined;
      const update = registerSW({
        immediate: true,
        onNeedRefresh: () => setApply(() => () => void update(true)),
        onRegisteredSW: (_url, r) => { reg = r; },
      });
      const check = () => { if (document.visibilityState === 'visible') void reg?.update().catch(() => {}); };
      const timer = setInterval(check, CHECK_EVERY_MS);
      document.addEventListener('visibilitychange', check);
      stop = () => { clearInterval(timer); document.removeEventListener('visibilitychange', check); };
    });
    return () => stop();
  }, []);

  if (!apply) return null;
  return <UpdatePrompt apply={apply} />;
}

/**
 * Bandeau affiche quand une nouvelle version attend. Les notes de cette version ne sont pas dans le code en cours: on lit
 * `/release-notes.json` du site deploye. Aucune note plus recente (fusion sans nouvelle release, fichier absent ou invalide): le bandeau reste simple.
 */
export function UpdatePrompt({ apply, current = RELEASE_VERSION }: { apply: () => void; current?: string }) {
  const [news, setNews] = useState<ReleaseEntry[]>([]);
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let live = true;
    void fetchLiveNotes().then((n) => { if (live && n) setNews(newerThan(n, current)); });
    return () => { live = false; };
  }, [current]);
  return (
    <div role="status" className="update-banner">
      <span>Nouvelle version disponible.</span>
      {news.length > 0 && <button ref={opener} className="btn btn-small btn-ghost" onClick={() => setOpen(true)}>Voir les nouveautés</button>}
      <button className="btn btn-small" onClick={apply}>Recharger</button>
      {open && <NewsSheet news={news} onReload={apply} onClose={() => { setOpen(false); opener.current?.focus(); }} />}
    </div>
  );
}

function NewsSheet({ news, onReload, onClose }: { news: ReleaseEntry[]; onReload: () => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.querySelector<HTMLElement>('button')?.focus(), []);
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') return onClose();
    if (e.key !== 'Tab' || !box.current) return;
    const items = [...box.current.querySelectorAll<HTMLElement>('button:not(:disabled)')];
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  // Portail dans <body>, comme « Signaler un probleme »: le voile `fixed` doit couvrir toute la fenetre.
  return createPortal(
    <div className="sheet-back" onKeyDown={onKeyDown}>
      <div ref={box} className="sheet" role="dialog" aria-modal="true" aria-labelledby="news-title">
        <h2 id="news-title">Ce qui change</h2>
        <ReleaseList releases={news} />
        <div className="err-actions">
          <button className="btn" onClick={onReload}>Recharger</button>
          <button className="btn btn-ghost" onClick={onClose}>Plus tard</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Apres un rechargement sur une version plus recente: un message unique mene a la page Nouveautes (la version vue est gardee dans le navigateur). */
export function NewVersionNotice() {
  const [show, setShow] = useState(false);
  useEffect(() => { if (takeNewVersionNotice()) setShow(true); }, []);
  if (!show) return null;
  return (
    <div role="status" className="update-banner">
      <span>QCMonster a changé.</span>
      <a className="btn btn-small btn-ghost" href="#/nouveautes" onClick={() => setShow(false)}>Voir les nouveautés</a>
      <button className="btn btn-small" onClick={() => setShow(false)}>Fermer</button>
    </div>
  );
}
