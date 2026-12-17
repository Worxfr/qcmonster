import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, api } from '../api';
import { useApp } from '../app-context';
import { Icon } from '../components/Icon';
import { Mascot, type Mood } from '../components/Mascot';
import { Rich } from '../components/Math';
import { Card, ErrorBox, Loading } from '../components/ui';
import { badgeLabel } from '../game';
import { errMsg, useLoad } from '../hooks';
import { emptyBankReason } from '../empty-bank';
import { VALIDATION_ENABLED } from '../env';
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
    const canValidate = VALIDATION_ENABLED && (doc?.validableCount ?? 0) > 0;
    return { d, why: doc ? emptyBankReason(doc.claims, canValidate) : undefined, canValidate };
  }, [docId, size]);
  if (s.loading) return <Loading />;
  if (!s.data) return <ErrorBox message={s.error} full onRetry={s.reload} />;
  return <QuizRun initial={s.data.d} notice={s.data.why} validateTo={s.data.canValidate ? `/doc/${encodeURIComponent(docId)}/valider` : undefined} reopen={() => api.session(docId, size)} multi={false} back={{ label: 'Retour à la fiche', path: `/doc/${encodeURIComponent(docId)}` }} />;
}

/**
 * Le test lui-meme. `reopen` rappelle le serveur pour un nouveau tirage: sur un 409 (le test a ete rouvert ailleurs ou a expire),
 * jamais en boucle. Une question dont la fiche a ete supprimee (404) est sautee.
 */
export function QuizRun({ initial, reopen, multi, back, notice, validateTo }: { initial: Draw; reopen: () => Promise<Draw>; multi: boolean; back: { label: string; path: string }; notice?: string; validateTo?: string }) {
  const { setProgress, addBadges, progress } = useApp();
  const stage = Math.max(2, Math.min(5, progress?.stage ?? 3)); // la mascotte garde le stade du joueur (le stade 1 est un œuf, sans visage)
  const [qs, setQs] = useState<Question[]>(initial.questions);
  const [short, setShort] = useState(initial.short === true);
  const [available, setAvailable] = useState(initial.available ?? initial.questions.length);
  const [i, setI] = useState(0);
  const [gap, setGap] = useState('');
  const [result, setResult] = useState<AnswerResult | null>(null);
  const [picked, setPicked] = useState<string | null>(null); // choix du QCM, pour le marquer apres le retour
  const [xp, setXp] = useState(0);
  const [good, setGood] = useState(0);
  const [done, setDone] = useState(0);
  const [docs, setDocs] = useState<Set<string>>(new Set());
  const [capped, setCapped] = useState(false);
  const [info, setInfo] = useState<string | null>(notice ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const feedbackRef = useRef<HTMLDivElement>(null);
  // Le retour est un bandeau fixe en bas; on s'assure que le bouton « Suivant » est visible aux petits ecrans.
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
          {validateTo && <button className="btn btn-ghost" onClick={() => go(validateTo)}><Icon name="user" size={18} /> Voir ce que je peux valider</button>}
        </div>
      </Card>
    );
  }

  if (!q) {
    const seen = docs.size;
    const pct = done > 0 ? Math.round((good / done) * 100) : 0;
    const mood: Mood = pct >= 80 ? 'fete' : pct >= 40 ? 'content' : 'triste';
    const line = pct >= 80 ? 'Quel score ! Tu maîtrises ce cours.' : pct >= 40 ? 'Encore un essai et ce sera parfait.' : "Pas grave : chaque erreur t'apprend quelque chose. On retente ?";
    return (
      <section className={`result result-${mood}`} aria-labelledby="res-h">
        {mood === 'fete' && <div className="confetti" aria-hidden="true">{Array.from({ length: 18 }, (_, k) => <i key={k} />)}</div>}
        <Mascot stage={stage} mood={mood} size={220} label={false} />
        <h2 id="res-h">{mood === 'fete' ? 'Bravo !' : mood === 'content' ? 'Bien joué !' : 'Bien essayé !'}</h2>
        <p className="result-line" role="status">{good} bonne{good > 1 ? 's' : ''} réponse{good > 1 ? 's' : ''} sur {done}, +{xp} XP. {line}</p>
        <ul className="stat-tiles">
          <li><Icon name="target" size={22} /><strong>{pct} %</strong><span>de réussite</span></li>
          <li><Icon name="check" size={22} /><strong>{good} sur {done}</strong><span>{plural(good, 'bonne réponse', 'bonnes réponses')}</span></li>
          <li><Icon name="zap" size={22} /><strong>+{xp} XP</strong><span>gagnés</span></li>
        </ul>
        {info && <p className="notice" role="status">{info}</p>}
        {multi && seen > 0 && <p>Tu as vu {seen} {plural(seen, 'fiche', 'fiches')}.</p>}
        {short && <p className="notice">Cette banque n'a que {available} {plural(available, 'question différente', 'questions différentes')}. Reviens quand tu auras scanné plus de pages.</p>}
        {capped && <p className="notice">Tu as gagné tous les points de cette fiche (50 sur 50). Tu peux continuer pour t'entraîner.</p>}
        <div className="result-actions">
          <button className="btn btn-big" onClick={() => go('/jeu')}><Icon name="game" /> Voir ma progression</button>
          <button className="btn btn-big btn-ghost" onClick={() => go(back.path)}>{back.label}</button>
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
      setPicked(choice);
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
    setPicked(null);
    setGap('');
    setInfo(null);
    setI(i + 1);
  };

  const total = qs.length;
  const pctDone = Math.round((i / total) * 100);
  return (
    <div className="quiz">
      <div className="quiz-top">
        <button type="button" className="quiz-close" onClick={() => go(back.path)} aria-label="Quitter le test"><Icon name="cross" size={22} /></button>
        <div className="qbar" role="progressbar" aria-label="Avancement du test" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pctDone}><div className="qbar-fill" style={{ width: `${Math.max(pctDone, 4)}%` }} /></div>
        <span className="quiz-xp"><Icon name="zap" size={16} />{xp}</span>
      </div>
      <h2 className="q-count">Question {i + 1} sur {total}</h2>
      {info && <p className="notice" role="status">{info}</p>}
      {multi && q.docTitle && <p className="muted from-doc"><Icon name="courses" size={16} /> {q.docTitle}</p>}
      {q.validated && <p className="question-validated"><Icon name="user" size={16} /> D'après ton cours, non vérifié dans des sources</p>}
      <div className="q-ask">
        <Mascot stage={stage} mood={result ? (result.correct ? 'content' : 'triste') : 'neutre'} size={96} label={false} />
        <p className="prompt"><Rich text={q.prompt} /></p>
      </div>
      {q.kind === 'qcm' ? (
        <ul className="choices">
          {(q.choices ?? []).map((c, k) => {
            const isRight = !!result && (result.correct ? picked === c : result.correctAnswer === c);
            const isWrong = !!result && !result.correct && picked === c;
            return (
              <li key={c}>
                <button className={`btn btn-choice${isRight ? ' is-right' : ''}${isWrong ? ' is-wrong' : ''}`} disabled={busy || !!result} onClick={() => answer(c)}>
                  <span className="choice-key" aria-hidden="true">{isRight ? <Icon name="check" size={18} /> : isWrong ? <Icon name="cross" size={18} /> : 'ABCDEF'[k] ?? k + 1}</span>
                  <span className="choice-text"><Rich text={c} /></span>
                  {isRight && <span className="sr-only"> (bonne réponse)</span>}
                  {isWrong && <span className="sr-only"> (ta réponse, fausse)</span>}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <form className={`stack gap-form${result ? ' is-answered' : ''}`} onSubmit={(e: FormEvent) => { e.preventDefault(); void answer(gap); }}>
          <label>Ta réponse
            <input value={gap} maxLength={300} autoComplete="off" disabled={!!result} onChange={(e) => setGap(e.target.value)} />
          </label>
          <button className="btn btn-big" disabled={busy || !!result}>Valider</button>
        </form>
      )}
      <ErrorBox message={error} />
      {result && (
        <div ref={feedbackRef} role="status" className={result.correct ? 'feedback ok' : 'feedback ko'}>
          <div className="fb-inner">
            <div className="fb-text">
              <p className="fb-title"><Icon name={result.correct ? 'check' : 'cross'} size={22} /><strong>{result.correct ? 'Bravo !' : 'Pas tout à fait.'}</strong> {result.xpGained > 0 && <span className="fb-xp">+{result.xpGained} XP</span>}</p>
              {!result.correct && result.correctAnswer && <p>La bonne réponse : <strong><Rich text={result.correctAnswer} /></strong></p>}
              {result.retired && <p className="notice">Cette question a été retirée après une correction du cours : elle ne rapporte pas de point.</p>}
              {result.capped && <p>Tu as gagné tous les points de cette fiche (50 sur 50). Tu peux continuer pour t'entraîner.</p>}
              {result.badges.map((b) => <p key={b}><Icon name="award" size={18} /> Nouveau badge : {badgeLabel(b)}</p>)}
            </div>
            <button className="btn btn-fb" onClick={next}>{i + 1 < qs.length ? 'Suivant' : 'Terminer'}</button>
          </div>
        </div>
      )}
    </div>
  );
}
