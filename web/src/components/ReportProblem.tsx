import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import { BUGREPORT_ENABLED } from '../env';
import { describeError, type Described } from '../errors';
import { buildReport } from '../support';

/**
 * « Signaler un probleme »: bouton + feuille. Envoie le seul contexte liste dans `buildReport` et un commentaire facultatif (500 caracteres).
 * Rien n'est mis en file sur l'appareil: si l'envoi echoue, le texte reste dans le champ.
 */
export function ReportProblem({ described, label = 'Signaler un problème' }: { described?: Described; label?: string }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  if (!BUGREPORT_ENABLED) return null;
  return (
    <>
      <button ref={opener} className="btn btn-ghost" onClick={() => setOpen(true)}>{label}</button>
      {open && <ReportSheet described={described} onClose={() => { setOpen(false); opener.current?.focus(); }} />}
    </>
  );
}

function ReportSheet({ described, onClose }: { described?: Described; onClose: () => void }) {
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ref, setRef] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => field.current?.focus(), []);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') return onClose();
    if (e.key !== 'Tab' || !box.current) return;
    const items = [...box.current.querySelectorAll<HTMLElement>('button:not(:disabled), textarea')];
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.createBugReport(buildReport(described, comment, { hash: window.location.hash, ua: navigator.userAgent, now: new Date(), version: __APP_VERSION__ }));
      setRef(r.ref);
    } catch (e) {
      const d = describeError(e);
      setError(d.code === 'QCM-LIM-04' ? d.message : "Je n'ai pas pu envoyer. Réessaie quand ta connexion revient.");
    } finally {
      setBusy(false);
    }
  }

  // Portail dans <body>: un parent avec `transform` ou `margin-left` (page a gauche du menu sur PC) ferait du voile `fixed` un voile partiel.
  return createPortal(
    <div className="sheet-back" onKeyDown={onKeyDown}>
      <div ref={box} className="sheet" role="dialog" aria-modal="true" aria-labelledby="report-title">
        <h2 id="report-title">Signaler un problème</h2>
        {ref ? (
          <>
            <p role="status">Merci, c'est envoyé. Référence : <strong>{ref}</strong></p>
            <button className="btn" onClick={onClose}>Fermer</button>
          </>
        ) : (
          <>
            <label htmlFor="report-comment">Dis-nous ce qui s'est passé (facultatif).</label>
            <textarea id="report-comment" ref={field} maxLength={500} rows={4} value={comment} onChange={(e) => setComment(e.target.value)} />
            <p className="muted">Nous envoyons : le code d'erreur, l'écran, la version de l'application, ton appareil et l'heure. Jamais tes photos, tes cours ni tes réponses. N'écris pas de nom ni de numéro de téléphone.</p>
            {error && <p role="alert" className="error">{error}</p>}
            <div className="err-actions">
              <button className="btn" onClick={() => void send()} disabled={busy}>{busy ? 'Envoi…' : 'Envoyer'}</button>
              <button className="btn btn-ghost" onClick={onClose}>Annuler</button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
