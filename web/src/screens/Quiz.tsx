import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, api } from '../api';
import { useApp } from '../app-context';
import { Icon, BADGE_ICON } from '../components/Icon';
import { Mascot } from '../components/Mascot';
import { Rich } from '../components/Math';
import { Card, ErrorBox, Loading } from '../components/ui';
import { badgeLabel } from '../game';
import { errMsg, useLoad } from '../hooks';
import { emptyBankReason } from '../empty-bank';
import { plural } from '../labels';
import { go } from '../router';
import type { AnswerResult, Question } from '../types';

/** Un tirage de questions (une fiche: `Session`; plusieurs fiches ou un dossier: `PracticeSession`). */
export interface Draw {
  questions: Question[];
  short?: boolean;
  available?: number;
}

export function Quiz({ docId, size }: { docId: string; size?: number }) {
  // Banque vide: on lit la fiche pour dire POURQUOI (aucune affirmation verifiee), au lieu d'un message vague.
  const s = useLoad(async () => {
    const d = await api.session(docId, size);
    if (d.questions.length > 0) return { d, why: undefined };
    const doc = await api.doc(docId).catch(() => null);
    return { d, why: doc ? emptyBankReason(doc.claims) : undefined };
  }, [docId, size]);
  if (s.loading) return <Loading />;
  if (!s.data) return <ErrorBox message={s.error} />;
  return <QuizRun initial={s.data.d} notice={s.data.why} reopen={() => api.session(docId, size)} multi={false} back={{ label: 'Retour à la fiche', path: `/doc/${encodeURIComponent(docId)}` }} />;
}

/**
 * Le test lui-meme. `reopen` rappelle le serveur pour un nouveau tirage: sur un 409 (le test a ete rouvert ailleurs ou a expire),
 * jamais en boucle. Une question dont la fiche a ete supprimee (404) est sautee.
 */
export function QuizRun({ initial, reopen, multi, back, notice }: { initial: Draw; reopen: () => Promise<Draw>; multi: boolean; back: { label: string; path: string }; notice?: string }) {
  const { setProgress, addBadges, progress, earnedBadges } = useApp();
  const [qs, setQs] = useState<Question[]>(initial.questions);
  const [short, setShort] = useState(initial.short === true);
  const [available, setAvailable] = useState(initial.available ?? initial.questions.length);
  const [i, setI] = useState(0);
  const [gap, setGap] = useState('');
  const [result, setResult] = useState<AnswerResult | null>(null);
  const [xp, setXp] = useState(0);
  const [good, setGood] = useState(0);
  const [done, setDone] = useState(0);
  const [docs, setDocs] = useState<Set<string>>(new Set());
  const [capped, setCapped] = useState(false);
  const [info, setInfo] = useState<string | null>(notice ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const feedbackRef = useRef<HTMLDivElement>(null);
  // B6: sur mobile, le retour (et son bouton « Suivant ») doit rester au-dessus de la barre du bas.
  useEffect(() => {
    if (result) feedbackRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [result]);

  const q = qs[i];

  if (!q && done === 0) {
    return (
      <Card title="Pas encore de questions">
        <p role="status">Il n'y a pas encore de question à jouer ici. Reviens au cours : dès qu'il y aura des questions, tu pourras t'entraîner.</p>
        {info && <p className="notice" role="status">{info}</p>}
        <div className="btn-row">
          <button className="btn" onClick={() => go(back.path)}>{back.label}</button>
        </div>
      </Card>
    );
  }

  if (!q) {
    const seen = docs.size;
    const pct = done > 0 ? Math.round((good / done) * 100) : 0;
    return (
      <section className="card result" aria-labelledby="result-h">
        <div className="confetti" aria-hidden="true">{Array.from({ length: 14 }, (_, k) => <i key={k} style={{ ['--k' as string]: k }} />)}</div>
        <Mascot stage={progress?.stage ?? 2} size={132} label={false} />
        <h2 id="result-h">Bravo !</h2>
        <p role="status" className="result-line">{good} bonne{good > 1 ? 's' : ''} réponse{good > 1 ? 's' : ''} sur {done}, +{xp} XP.</p>
        <ul className="result-tiles" aria-hidden="true">
          <li><Icon name="target" size={22} /><strong>{pct} %</strong><span>de réussite</span></li>
          <li><Icon name="zap" size={22} /><strong>+{xp}</strong><span>XP gagnés</span></li>
          <li><Icon name="check" size={22} /><strong>{good}/{done}</strong><span>bonnes réponses</span></li>
        </ul>
        {info && <p className="notice" role="status">{info}</p>}
        {multi && seen > 0 && <p>Tu as vu {seen} {plural(seen, 'fiche', 'fiches')}.</p>}
        {short && <p className="notice">Cette banque n'a que {available} {plural(available, 'question différente', 'questions différentes')}. Reviens quand tu auras scanné plus de pages.</p>}
        {capped && <p className="notice">Tu as gagné tous les points de cette fiche (50 sur 50). Tu peux continuer pour t'entraîner.</p>}
        {earnedBadges.length > 0 && <p className="muted"><Icon name="award" size={16} /> {earnedBadges.length} badge{earnedBadges.length > 1 ? 's' : ''} dans ta collection.</p>}
        <div className="btn-row">
          <button className="btn" onClick={() => go('/jeu')}>Voir ma progression</button>
          <button className="btn btn-ghost" onClick={() => go(back.path)}>{back.label}</button>
        </div>
      </section>
    );
  }

  async function answer(choice: string) {
    if (busy || result || !choice.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.answer(q.questionId, choice);
      setResult(r);
      setProgress(r.progress);
      setXp((x) => x + r.xpGained);
      if (r.correct) setGood((g) => g + 1);
      if (r.capped) setCapped(true);
      if (r.badges.length) addBadges(r.badges);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        // Le test a ete rouvert ailleurs (autre onglet) ou a expire: on reprend ici avec un nouveau tirage.
        try {
          const d = await reopen();
          setQs(d.questions);
          setShort(d.short === true);
          setAvailable(d.available ?? d.questions.length);
          setI(0);
          setGap('');
          setInfo('Ton test a été rouvert ailleurs, on reprend ici.');
        } catch (e2) {
          setError(errMsg(e2));
        }
      } else if (e instanceof ApiError && e.status === 404) {
        setInfo('Cette fiche n\'existe plus, on passe à la question suivante.');
        setGap('');
        setI((n) => n + 1);
      } else setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  const next = () => {
    if (q.docId) setDocs((d) => new Set(d).add(q.docId as string));
    setDone((n) => n + 1);
    setResult(null);
    setGap('');
    setInfo(null);
    setI(i + 1);
  };

  return (
    <Card title={`Question ${i + 1} sur ${qs.length}`}>
      {info && <p className="notice" role="status">{info}</p>}
      {multi && q.docTitle && <p className="muted from-doc"><Icon name="courses" size={16} /> {q.docTitle}</p>}
      <div className="q-progress" role="progressbar" aria-label="Avancement du test" aria-valuemin={0} aria-valuemax={qs.length} aria-valuenow={i + (result ? 1 : 0)}><div className="q-progress-fill" style={{ width: `${((i + (result ? 1 : 0)) / qs.length) * 100}%` }} /></div>
      <p className="prompt"><Rich text={q.prompt} /></p>
      {q.kind === 'qcm' ? (
        <ul className="choices">
          {(q.choices ?? []).map((c) => (
            <li key={c}>
              <button className="btn btn-choice" disabled={busy || !!result} onClick={() => answer(c)}><Rich text={c} /></button>
            </li>
          ))}
        </ul>
      ) : (
        <form className="stack" onSubmit={(e: FormEvent) => { e.preventDefault(); void answer(gap); }}>
          <label>Ta réponse
            <input value={gap} maxLength={300} autoComplete="off" disabled={!!result} onChange={(e) => setGap(e.target.value)} />
          </label>
          <button className="btn" disabled={busy || !!result}>Valider</button>
        </form>
      )}
      <ErrorBox message={error} />
      {result && (
        <div ref={feedbackRef} role="status" className={result.correct ? 'feedback ok' : 'feedback ko'}>
          <p className="fb-head"><Icon name={result.correct ? 'check' : 'cross'} size={22} className="fb-ic" /><strong>{result.correct ? 'Bravo !' : 'Pas tout à fait.'}</strong> {result.xpGained > 0 && <span className="xp-gain"><Icon name="zap" size={16} />+{result.xpGained} XP</span>}</p>
          {!result.correct && result.correctAnswer && <p>La bonne réponse : <strong><Rich text={result.correctAnswer} /></strong></p>}
          {result.retired && <p className="notice">Cette question a été retirée après une correction du cours : elle ne rapporte pas de point.</p>}
          {result.capped && <p>Tu as gagné tous les points de cette fiche (50 sur 50). Tu peux continuer pour t'entraîner.</p>}
          {result.badges.map((b) => <p key={b} className="badge-new"><Icon name={BADGE_ICON[b] ?? 'award'} size={18} /> Nouveau badge : {badgeLabel(b)}</p>)}
          <button className="btn" onClick={next}>{i + 1 < qs.length ? 'Suivant' : 'Terminer'}</button>
        </div>
      )}
    </Card>
  );
}
