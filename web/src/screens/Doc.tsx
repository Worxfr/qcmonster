import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useApp } from '../app-context';
import { FolderSelect, useFolders } from '../components/FolderSelect';
import { Icon } from '../components/Icon';
import { SubjectArt } from '../components/Mascot';
import { subjectLabel } from '../labels';
import { Card, ErrorBox, Loading } from '../components/ui';
import { errMsg, useLoad } from '../hooks';
import { go } from '../router';
import type { Doc as DocT } from '../types';
import { folderError } from './Folders';
import { SizePicker } from './Practice';
import { Rich } from '../components/Math';
import { hasExercices } from '../exo';
import { SHARE_ENABLED, VALIDATION_ENABLED } from '../env';
import { ValidatePanel } from '../components/ValidatePanel';
import { FicheText } from './FicheText';
import { FigureView } from './confirm/FigureCard';
import './confirm/confirm.css';

const RECALL = { date: 'Date', formule: 'Formule', definition: 'Définition', nombre: 'Nombre' } as const;

export function DocView({ id, claimId }: { id: string; claimId?: string }) {
  const d = useLoad(() => api.doc(id), [id]);
  const [fresh, setFresh] = useState<DocT | null>(null); // V1: la fiche relue par le panneau « À valider » (sans recharger toute la page)
  useEffect(() => {
    if (claimId === 'valider' && d.data) document.getElementById('a-valider')?.scrollIntoView?.({ block: 'start' });
  }, [claimId, d.data]);
  const { setProgress, addBadges } = useApp();
  const [error, setError] = useState<string | null>(null);
  const [read, setRead] = useState<{ xp: number } | null>(null);
  const [reading, setReading] = useState(false);
  const [size, setSize] = useState(10); // taille du test (Q1)
  if (d.loading) return <Loading />;
  if (!d.data) return <ErrorBox message={d.error} full onRetry={d.reload} />;
  const doc = fresh?.docId === id ? fresh : d.data;

  async function remove() {
    if (!window.confirm('Supprimer cette fiche et ses questions ?')) return;
    try {
      await api.deleteDoc(id);
      go('/');
    } catch (e) {
      setError(errMsg(e));
    }
  }

  async function markRead() {
    setReading(true);
    setError(null);
    try {
      const r = await api.markRead(id);
      setProgress(r.progress);
      if (r.badges.length) addBadges(r.badges);
      setRead({ xp: r.xpGained });
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setReading(false);
    }
  }

  return (
    <div className="docpage">
      <header className={`doc-hero th-${doc.subject ?? 'autre'}`}>
        <SubjectArt subject={doc.subject} size={88} />
        <div className="grow">
          {doc.subject && <span className="doc-subj">{subjectLabel(doc.subject)}{doc.topic ? ` · ${doc.topic}` : ''}</span>}
          <h1>{doc.title}</h1>
        </div>
      </header>
      <div className="doc-grid">
        <section className="card paper"><h2 className="sr-only">Le cours</h2>
          <FicheText doc={doc} docId={id} focusClaimId={claimId === 'valider' ? undefined : claimId} />
          {doc.figures?.map((f) => <FigureView key={f.figureId} figure={f} />)}
          {doc.recall?.length ? (
            <section className="recall" aria-labelledby="recall-h">
              <h3 id="recall-h"><Icon name="bulb" size={20} /> À retenir</h3>
              <ul>
                {doc.recall.map((r) => (
                  <li key={`${r.claimId}-${r.kind}`}>
                    <span className="recall-kind">{RECALL[r.kind]}</span>
                    <span><Rich text={r.text} formula={false} /></span>
                    {!r.verified && <span className={r.validated ? 'recall-nv recall-valid' : 'recall-nv'}>{r.validated ? 'validé, non vérifié' : 'non vérifié'}</span>}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {VALIDATION_ENABLED && <ValidatePanel docId={id} doc={doc} viewer="eleve" onDoc={setFresh} />}
        </section>
        <aside className="doc-side">
          <section className="card train" aria-label="S'entraîner">
            <SizePicker value={size} onChange={setSize} />
            <button className="btn btn-big btn-play" onClick={() => go(`/quiz/${encodeURIComponent(id)}${size === 10 ? '' : `?size=${size}`}`)}><Icon name="play" size={24} /> S'entraîner</button>
            {hasExercices(doc.subject) && <button className="btn btn-big btn-ghost" onClick={() => go(`/exercices/${encodeURIComponent(id)}`)}><Icon name="pencil" size={20} /> Un exercice</button>}
            {SHARE_ENABLED && <button className="btn btn-big btn-ghost" onClick={() => go(`/partager/${encodeURIComponent(id)}`)}><Icon name="link" size={20} /> Partager des questions</button>}
          </section>
          <Card title="Fini de lire ?">
            {read ? (
              <p role="status" className="ok"><Icon name="check" size={18} /> {read.xp > 0 ? `Bien lu ! +${read.xp} XP.` : "C'est noté. Les points de lecture de cette fiche sont déjà pris aujourd'hui."}</p>
            ) : (
              <>
                <p className="muted">Quand tu as tout lu, dis-le pour gagner des points.</p>
                <button className="btn" onClick={markRead} disabled={reading}>{reading ? 'Un instant…' : <><Icon name="read" size={20} /> J'ai tout lu</>}</button>
              </>
            )}
          </Card>
          <FolderCard docId={id} initial={doc.folderId ?? ''} />
          <ErrorBox message={error} />
          <button className="btn btn-ghost btn-quiet" onClick={remove}>Supprimer cette fiche</button>
        </aside>
      </div>
    </div>
  );
}

/** Ranger la fiche dans un dossier, la changer de dossier ou la sortir du dossier (effet immediat). */
function FolderCard({ docId, initial }: { docId: string; initial: string }) {
  const { folders, add } = useFolders();
  const [current, setCurrent] = useState(initial);
  const created = useRef(new Map<string, string>()); // un dossier tout juste cree n'est pas encore dans `folders` quand on range la fiche
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function move(to: string) {
    if (busy) return;
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      if (to) await api.addToFolder(to, [docId]);
      else await api.removeFromFolder(current, docId);
      setCurrent(to);
      setMsg(to ? `Rangée dans « ${created.current.get(to) ?? folders.find((f) => f.folderId === to)?.name ?? 'ce dossier'} ».` : 'Sortie du dossier.');
    } catch (e) {
      setErr(folderError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="Dossier">
      <FolderSelect disabled={busy} label="Cette fiche est dans" value={current} onChange={(f) => void move(f)} folders={folders} onCreated={(f) => { created.current.set(f.folderId, f.name); add(f); }} none="Aucun dossier" />
      {msg && <p role="status" className="ok">{msg}</p>}
      {err && <p role="alert" className="error">{err}</p>}
    </Card>
  );
}
