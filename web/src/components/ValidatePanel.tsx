import { useEffect, useState } from 'react';
import { api } from '../api';
import { errMsg } from '../hooks';
import { Rich } from './Math';
import { Icon } from './Icon';
import { ErrorBox, Pill } from './ui';
import type { Doc } from '../types';
import { VALIDATED_NOTE, validable, validatedClaims, whoWhen } from '../validated';

const POLL_MS = 3000;

/**
 * V1 (docs/VALIDATED-design.md 4): valider le contenu qu'aucune source n'a pu vérifier. Section « À valider » de la fiche, RÉSERVÉE À L'ÉLÈVE (le parent ne lit pas le texte des cours).
 * Une affirmation validée reste « non vérifiable » pour les sources: elle gagne seulement une pastille distincte de « Vérifié » et peut recevoir des questions.
 * Une affirmation contredite par des sources n'est jamais proposée.
 */
export function ValidatePanel({ docId, doc, onDoc }: { docId: string; doc: Doc; onDoc: (d: Doc) => void }) {
  const todo = validable(doc.claims);
  const done = validatedClaims(doc.claims);
  const job = doc.questionJob;
  const [busy, setBusy] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const refresh = async () => onDoc(await api.doc(docId));
  async function run(fn: () => Promise<unknown>, message?: string) {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      await fn();
      await refresh();
      if (message) setNote(message);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  // Un lot de questions est en cours: on relit la fiche toutes les 3 s (la fiche entière ne se recharge pas, le texte lu reste en place).
  useEffect(() => {
    if (job !== 'en_cours') return;
    const t = setInterval(() => { void refresh().catch(() => undefined); }, POLL_MS);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job, docId]);

  if (todo.length === 0 && done.length === 0) return null;

  return (
    <section className="validate" id="a-valider" aria-labelledby="valid-h">
      <h2 id="valid-h"><Icon name="user" size={22} /> À valider</h2>
      {todo.length > 0 ? (
        <>
          <p className="validate-intro">
            {todo.length === 1 ? "Cette phrase n'a pas pu être vérifiée dans des sources." : `Ces ${todo.length} phrases n'ont pas pu être vérifiées dans des sources.`}{' '}
            Valide seulement ce que ton cours dit vraiment. En cas de doute, demande à ton professeur.
          </p>
          <ul className="validate-list">
            {todo.map((c) => (
              <li key={c.claimId}>
                <span className="validate-text" id={`vt-${c.claimId}`}><Rich text={c.text} /></span>
                <button type="button" className="btn btn-small" disabled={busy} onClick={() => void run(() => api.validate(docId, { claimIds: [c.claimId] }))} aria-describedby={`vt-${c.claimId}`}>
                  <Icon name="check" size={16} /> Valider
                </button>
              </li>
            ))}
          </ul>
          {confirmAll ? (
            <div className="validate-confirm" role="group" aria-label="Confirmer">
              <p role="status">Tu confirmes que {todo.length === 1 ? 'cette affirmation est juste' : `ces ${todo.length} affirmations sont justes`} d'après ton cours ?</p>
              <div className="btn-row">
                <button type="button" className="btn" disabled={busy} onClick={() => void run(async () => { await api.validate(docId, { all: true }); setConfirmAll(false); }, 'Les questions arrivent dans un instant.')}>Oui, tout valider</button>
                <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setConfirmAll(false)}>Non, relire</button>
              </div>
            </div>
          ) : (
            todo.length > 1 && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setConfirmAll(true)}>Tout valider ({todo.length})</button>
          )}
        </>
      ) : (
        <p className="validate-intro">Tout ce qui n'a pas pu être vérifié est validé. Tu peux annuler une validation à tout moment.</p>
      )}

      {done.length > 0 && (
        <>
          <h3>Déjà validé</h3>
          <ul className="validate-list validate-done">
            {done.map((c) => (
              <li key={c.claimId}>
                <span className="validate-text" id={`vt-${c.claimId}`}>
                  <Pill status="non_verifiable" validated />
                  <span className="validate-who">{c.validation ? whoWhen(c.validation) : ''}</span>
                  <Rich text={c.text} />
                </span>
                <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void run(() => api.unvalidate(docId, { claimIds: [c.claimId] }))} aria-describedby={`vt-${c.claimId}`}>
                  <Icon name="undo" size={16} /> Annuler
                </button>
              </li>
            ))}
          </ul>
          <p className="muted">{VALIDATED_NOTE} Les questions posées sur ces phrases s'appuient sur ton cours, pas sur des sources.</p>
          <div className="btn-row">
            {job !== 'en_cours' && <button type="button" className="btn" disabled={busy} onClick={() => void run(async () => { await api.validatedQuestions(docId); }, 'Les questions arrivent dans un instant.')}><Icon name="sparkles" size={18} /> Créer les questions</button>}
            {done.length > 1 && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void run(() => api.unvalidate(docId, { all: true }))}>Tout annuler</button>}
          </div>
        </>
      )}
      {job === 'en_cours' && <p role="status" className="validate-job"><Icon name="hourglass" size={18} /> Création des questions en cours…</p>}
      {job === 'prete' && <p role="status" className="ok"><Icon name="check" size={18} /> Les questions sont prêtes : tu peux t'entraîner sur cette fiche.</p>}
      {job === 'echec' && <p role="alert" className="error">Les questions n'ont pas pu être créées. Tu peux réessayer avec « Créer les questions ».</p>}
      {note && job !== 'en_cours' && job !== 'prete' && <p role="status" className="ok">{note}</p>}
      <ErrorBox message={error} />
    </section>
  );
}
