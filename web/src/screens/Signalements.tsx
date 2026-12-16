import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { Icon } from '../components/Icon';
import { Back, Card, Chip, ErrorBox, Loading, PageHead } from '../components/ui';
import { go } from '../router';
import { useLoad } from '../hooks';
import { fixError, textOk, TEXT_MAX, wordDiff } from '../reportfix';
import type { ReportDetail, ReportItem, ReportProposal } from '../types';
import './reportfix.css';

const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
const TABS = [['ouvert', 'À traiter'], ['valide', 'Traités'], ['rejete', 'Rejetés']] as const;

/** #169: liste des signalements de la famille (parent seul). Aucun texte de cours dans la liste. */
export function Signalements() {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('ouvert');
  const l = useLoad(() => api.reports(tab), [tab]);
  const items: ReportItem[] = l.data?.items ?? [];
  return (
    <>
      <Back href="#/">Tableau de bord</Back>
      <PageHead icon="flag" title="Signalements" sub="Tes enfants signalent une erreur dans une phrase de leur cours. Toi, tu décides de la corriger ou de la retirer." tone="sun" />
      <div className="rf-tabs" role="tablist" aria-label="Filtre des signalements">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`btn btn-ghost${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      {l.loading ? <Loading /> : l.error ? <ErrorBox message={fixError(new Error(l.error))} /> : items.length === 0 ? (
        <Card><p className="muted">Aucun signalement {tab === 'ouvert' ? 'à traiter' : 'dans cette liste'}.</p></Card>
      ) : (
        <ul className="rf-list">
          {items.map((r) => (
            <li key={r.reportId}>
              <a className="rf-row card" href={`#/signalements/${encodeURIComponent(r.reportId)}`}>
                <span className="rf-row-top"><strong>{r.studentName ?? 'Élève'}</strong><span className="muted">{r.docTitle ?? 'Fiche'} · {dayLabel(r.createdAt)}</span></span>
                <span className="rf-quote">« {r.comment} »</span>
                <span className="rf-chips">
                  {r.hasSentence ? <Chip icon="pencil" soft>Phrase à corriger</Chip> : <Chip icon="info" soft>{r.reason === 'phrase_deja_traitee' ? 'Phrase déjà traitée' : 'Sans phrase précise'}</Chip>}
                  {r.fix && <Chip icon={r.fix.state === 'termine' ? 'ok' : r.fix.state === 'echec' ? 'warn' : 'hourglass'} soft>{r.fix.state === 'termine' ? 'Correction faite' : r.fix.state === 'echec' ? 'Correction échouée' : 'Correction en cours'}</Chip>}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Diff({ before, after }: { before: string; after: string }) {
  return (
    <p className="rf-diff" aria-label="Phrase corrigée, changements marqués">
      {wordDiff(before, after).map((p, k) => (p.kind === 'same' ? <span key={k}>{p.text}</span> : p.kind === 'add' ? <ins key={k}>{p.text}</ins> : <del key={k}>{p.text}</del>))}
    </p>
  );
}

type Choice = 'corriger' | 'retirer' | 'garder';

/** Detail: phrase actuelle, proposition (modifiable), choix, apercu, application puis paiement apres la fin de la correction. */
export function Signalement({ id }: { id: string }) {
  const d = useLoad(() => api.reportDetail(id), [id]);
  const [proposal, setProposal] = useState<ReportProposal | null>(null);
  const [proposing, setProposing] = useState(false);
  const [choice, setChoice] = useState<Choice>('corriger');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const asked = useRef(false);
  const r: ReportDetail | null = d.data;

  // Proposition demandee une fois, a l'ouverture (jamais au depot du signalement).
  useEffect(() => {
    if (!r || asked.current) return;
    if (r.proposal) { setProposal(r.proposal); setText(r.proposal.texte ?? r.sentence?.text ?? ''); setChoice(r.proposal.action === 'retirer' ? 'retirer' : 'corriger'); asked.current = true; return; }
    if (r.status !== 'ouvert' || !r.hasSentence || r.fix) { asked.current = true; return; }
    asked.current = true;
    setText(r.sentence?.text ?? '');
    setProposing(true);
    api.proposeFix(id).then(
      (p) => { setProposal(p.proposal); if (p.proposal.action !== 'aucune') { setText(p.proposal.texte ?? r.sentence?.text ?? ''); setChoice(p.proposal.action === 'retirer' ? 'retirer' : 'corriger'); } },
      () => setProposal({ action: 'aucune', erreur: 'indisponible' }),
    ).finally(() => setProposing(false));
  }, [r, id]);

  // Une correction en cours: lecture de l'etat jusqu'a la fin, puis validation (XP verses une fois).
  const state = r?.fix?.state;
  useEffect(() => {
    if (!r || r.status !== 'ouvert' || !state) return;
    if (state === 'en_cours') { const t = window.setTimeout(d.reload, 2500); return () => window.clearTimeout(t); }
    if (state === 'termine') {
      setBusy(true);
      api.validateReport(id, 'valide').then(() => { setDone('Correction appliquée. L’élève a gagné ses points de chasseur d’erreurs.'); d.reload(); }, (e) => setError(fixError(e))).finally(() => setBusy(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, r?.status]);

  if (d.loading && !r) return <Loading />;
  if (!r) return (<><Back href="#/signalements">Signalements</Back><ErrorBox message={fixError(new Error(d.error ?? ''))} /></>);
  const old = r.sentence?.text ?? '';
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setError(null); try { await fn(); } catch (e) { setError(fixError(e)); } finally { setBusy(false); } };
  const apply = () => run(async () => {
    if (choice === 'garder') { await api.validateReport(id, 'rejete'); setDone('Signalement rejeté. Rien n’a changé.'); go('/signalements'); return; }
    await api.applyFix(id, { action: choice, previewHash: r.previewHash ?? '', ...(choice === 'corriger' ? { text: text.trim() } : {}) });
    d.reload();
  });
  const undo = () => { if (window.confirm('Remettre l’ancienne phrase et ses questions ? Les points déjà gagnés sont gardés.')) void run(async () => { await api.undoFix(id); setDone('Correction annulée. L’ancienne phrase est revenue.'); asked.current = false; d.reload(); }); };
  const open = r.status === 'ouvert' && r.hasSentence && (!r.fix || r.fix.state === 'echec');
  const valid = choice === 'garder' || choice === 'retirer' || (textOk(text) && text.trim() !== old.trim());
  const q = r.impact?.questionsRemoved ?? 0;

  return (
    <>
      <Back href="#/signalements">Signalements</Back>
      <PageHead icon="flag" title={`Signalement de ${r.studentName ?? 'ton enfant'}`} sub={`${r.docTitle ?? 'Fiche'} · ${dayLabel(r.createdAt)}`} tone="sun" />
      {error && <ErrorBox message={error} />}
      {done && <p className="rf-done" role="status"><Icon name="ok" size={18} /> {done}</p>}
      <Card title="Ce qu’il ou elle a écrit">
        <blockquote className="rf-quote big">{r.comment}</blockquote>
      </Card>

      {!r.hasSentence && <Card><p className="muted">{r.reason === 'phrase_deja_traitee' ? 'La phrase de ce signalement a déjà été corrigée ou retirée.' : 'Ce signalement ne désigne pas une phrase précise du cours : tu peux seulement le valider ou le rejeter.'}</p>
        {r.status === 'ouvert' && <div className="rf-actions"><button className="btn" disabled={busy} onClick={() => void run(async () => { await api.validateReport(id, 'valide'); go('/signalements'); })}>Valider</button><button className="btn btn-ghost" disabled={busy} onClick={() => void run(async () => { await api.validateReport(id, 'rejete'); go('/signalements'); })}>Rejeter</button></div>}</Card>}

      {r.hasSentence && (
        <Card title="Phrase du cours">
          <p className="rf-sentence">{old}</p>
          <p className="muted rf-note">Tu vois cette seule phrase, pas le reste du cours.</p>
        </Card>
      )}

      {open && (
        <Card title="Que faire ?">
          {proposing ? <p className="muted" role="status"><Icon name="hourglass" size={16} /> L’assistant cherche une correction…</p> : proposal?.raison && <p className="muted rf-note">Proposition : {proposal.raison}</p>}
          {!proposing && proposal?.action === 'aucune' && <p className="muted rf-note">{proposal.erreur === 'indisponible' ? 'Pas de proposition pour le moment.' : 'Pas de proposition automatique.'} Écris la correction toi-même ou retire la phrase.</p>}
          <fieldset className="rf-choices" disabled={busy || proposing}>
            <legend className="sr-only">Action</legend>
            {([['corriger', 'Corriger la phrase'], ['retirer', 'Retirer la phrase'], ['garder', 'Garder tel quel (rejeter)']] as const).map(([k, label]) => (
              <label key={k} className={`rf-choice${choice === k ? ' on' : ''}`}><input type="radio" name="rf" checked={choice === k} onChange={() => setChoice(k)} /> <span>{label}</span></label>
            ))}
          </fieldset>
          {choice === 'corriger' && (
            <>
              <label className="rf-label" htmlFor="rf-text">Nouvelle phrase (tu peux la modifier)</label>
              <textarea id="rf-text" className="rf-text" rows={4} maxLength={TEXT_MAX} value={text} onChange={(e) => setText(e.target.value)} disabled={busy || proposing} />
              {text.trim() !== old.trim() && textOk(text) && <><p className="rf-label">Aperçu des changements</p><Diff before={old} after={text.trim()} /></>}
            </>
          )}
          {choice === 'retirer' && <p className="rf-note">La phrase disparaît du cours de ton enfant.</p>}
          <p className="rf-impact"><Icon name="info" size={16} /> {choice === 'garder' ? 'Rien ne change : ni le cours, ni les points.' : `${q} ${q > 1 ? 'questions sur cette phrase seront retirées' : 'question sur cette phrase sera retirée'}${choice === 'corriger' ? ' ; de nouvelles pourront être créées après une vérification dans des sources' : ''}. Tu pourras annuler.`}</p>
          <div className="rf-actions">
            <button className="btn" disabled={busy || proposing || !valid} onClick={() => void apply()}>{choice === 'garder' ? 'Rejeter le signalement' : choice === 'corriger' ? 'Appliquer la correction' : 'Retirer la phrase'}</button>
            <a className="btn btn-ghost" href="#/signalements">Plus tard</a>
          </div>
        </Card>
      )}

      {r.fix && (
        <Card title="Correction">
          {r.fix.state === 'en_cours' && <p role="status"><Icon name="hourglass" size={16} /> {r.fix.action === 'retirer' ? 'Retrait' : 'Correction'} en cours : la nouvelle phrase est vérifiée dans des sources. Cela peut prendre quelques minutes.</p>}
          {r.fix.state === 'echec' && <><p role="alert"><Icon name="warn" size={16} /> La modification a échoué : le cours n’a pas changé. Tu peux réessayer.</p><button className="btn" onClick={() => { asked.current = false; d.reload(); }}>Recharger</button></>}
          {r.fix.state === 'termine' && (
            <>
              <p><Icon name="ok" size={16} /> {r.fix.action === 'retirer' ? 'Phrase retirée.' : 'Phrase corrigée.'} Les anciennes questions sont retirées.</p>
              <button className="btn btn-ghost" disabled={busy} onClick={undo}><Icon name="undo" size={16} /> Annuler la correction</button>
            </>
          )}
        </Card>
      )}
    </>
  );
}
