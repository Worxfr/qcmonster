import { useEffect, useState } from 'react';
import { api } from '../api';
import { useApp } from '../app-context';
import { Icon } from '../components/Icon';
import { Mascot, PlayerMascot, SubjectArt } from '../components/Mascot';
import { ErrorBox, Loading } from '../components/ui';
import { levelProgress, stageName } from '../game';
import { useLoad } from '../hooks';
import { fmtDay, plural, subjectClass, subjectLabel, timeLeft } from '../labels';
import type { ScanSummary } from '../types';
import { go } from '../router';

export function Home() {
  const { me, progress } = useApp();
  const docs = useLoad(() => api.listScans({ status: 'termine', limit: 5 }), []);
  const review = useReview();
  const lp = progress ? levelProgress(progress.xp, progress.level) : null;
  const last = docs.data?.items.find((d) => d.docId); // le cours le plus recent, pour la carte « On continue ? »
  return (
    <div className="home">
      <section className="hero" aria-label="Ma progression">
        <div className="hero-top">
          <div className="hero-text">
            <h1>Salut {me.displayName ?? me.pseudo ?? 'toi'} !</h1>
            {progress && lp ? (
              <>
                <p className="hero-level"><strong>Niveau {progress.level}</strong><span aria-hidden="true">·</span><span>{progress.xp} XP</span></p>
                <div className="xpbar" role="progressbar" aria-label="Progression vers le niveau suivant" aria-valuemin={0} aria-valuemax={100} aria-valuenow={lp.pct}>
                  <div className="xpbar-fill" style={{ width: `${Math.max(lp.pct, 6)}%` }} />
                </div>
                <p className="hero-next">Encore {lp.remaining} XP pour passer au niveau {progress.level + 1}.</p>
                <p className="hero-stage"><Icon name="sparkles" size={14} /> {stageName(progress.stage)}</p>
              </>
            ) : (
              <Loading />
            )}
          </div>
          <Mascot stage={progress?.stage ?? 2} size={150} label={false} />
        </div>
        {progress && (
          <ul className="hero-stats">
            <li><Icon name="flame" size={22} /><strong>{progress.streakDays}</strong><span>{progress.streakDays > 1 ? 'jours' : 'jour'} de suite</span></li>
            <li><Icon name="pages" size={22} /><strong>{progress.pagesRemaining}<small>/{progress.pagesLimit}</small></strong><span>{plural(progress.pagesRemaining, 'page restante', 'pages restantes')}</span><span className="sr-only"> sur {progress.pagesLimit} ce mois-ci</span></li>
          </ul>
        )}
        <button className="btn btn-cta" onClick={() => go('/scan')}><Icon name="scan" size={24} /> Scanner un cours</button>
        <p className="hero-link"><a href="#/profil">Mon profil</a></p>
      </section>

      <div className="home-main">
        {review.length > 0 && (
          <section className="card review-card" aria-label="À relire">
            <h2><Icon name="pencil" size={20} /> À relire</h2>
            <ul className="list">
              {review.map((s) => {
                const left = timeLeft(s.status.expiresAt);
                const soon = s.status.expiresSoon;
                return (
                  <li key={s.scanId} className={`run-row${soon ? ' soon' : ''}`} role={soon ? 'status' : undefined}>
                    <span className="grow">
                      <strong>{s.subject ? subjectLabel(s.subject) : 'Cours à relire'}{s.topic ? ` · ${s.topic}` : ''}</strong><br />
                      <span className="muted">
                        {s.pages} {plural(s.pages, 'page', 'pages')}
                        {left && <> · {soon ? <><Icon name="hourglass" size={14} /> {left.replace('Il reste ', 'Plus que ')}, relis-le vite</> : left}</>}
                      </span>
                    </span>
                    <button type="button" className="btn btn-small" onClick={() => go(`/job/${encodeURIComponent(s.scanId)}`)}>Relire<span className="sr-only"> ce scan</span></button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {last?.docId && (
          <section className={`resume th-${last.subject ?? 'autre'}`} aria-labelledby="resume-h">
            <SubjectArt subject={last.subject} size={76} />
            <div className="grow">
              <p className="resume-kicker" id="resume-h">On continue ?</p>
              <p className="resume-title">{last.title ?? 'Ton dernier cours'}</p>
            </div>
            <a className="btn btn-resume" href={`#/quiz/${encodeURIComponent(last.docId)}`}><Icon name="play" size={22} /> S'entraîner<span className="sr-only"> sur ce cours</span></a>
          </section>
        )}
        <section aria-labelledby="mes-cours-h">
          <div className="sec-head">
            <h2 id="mes-cours-h">Mes cours</h2>
            <a className="sec-link" href="#/docs">Tous mes cours <Icon name="next" size={16} /></a>
          </div>
          {docs.loading && <Loading />}
          <ErrorBox message={docs.error} />
          {docs.data && docs.data.items.length === 0 && (
            <div className="empty-art">
              <PlayerMascot mood="neutre" size={140} label={false} />
              <p>Pas encore de cours. Scanne ta première page !</p>
            </div>
          )}
          <ul className="course-list">
            {docs.data?.items.filter((d) => d !== last).map((d) => (
              <li key={`${d.scanId}-${d.docId ?? ''}`}>
                <a className={`course-card ${d.subject ? `th-${d.subject}` : 'th-autre'}`} href={d.docId ? `#/doc/${encodeURIComponent(d.docId)}` : `#/job/${encodeURIComponent(d.scanId)}`}>
                  <SubjectArt subject={d.subject} size={64} />
                  <span className="grow">
                    <strong className="course-title">{d.title ?? (d.status.stage === 'echec' ? 'Cours sans titre' : 'Cours en lecture…')}</strong>
                    <span className="course-meta">
                      {d.status.stage === 'echec' ? <span className="pill pill-warn"><Icon name="cross" size={14} /> Pas réussi</span> : d.subject && <span className={subjectClass(d.subject)}>{subjectLabel(d.subject)}</span>}
                      <span className="muted">{fmtDay(d.createdAt)}</span>
                    </span>
                  </span>
                  <Icon name="next" size={22} className="chev" />
                </a>
              </li>
            ))}
          </ul>
          <p className="home-links"><a className="btn btn-small btn-ghost" href="#/folders"><Icon name="folder" size={18} /> Mes dossiers</a></p>
        </section>
      </div>
    </div>
  );
}

/** Scans a relire (GET /scans?status=a_confirmer): au chargement puis toutes les 60 s tant que l'onglet est visible. */
function useReview(): ScanSummary[] {
  const [items, setItems] = useState<ScanSummary[]>([]);
  useEffect(() => {
    let live = true;
    const load = () => {
      if (document.hidden) return;
      api.listScans({ status: 'a_confirmer', sort: 'date', order: 'asc', limit: 5 }).then((r) => live && setItems(r.toReview > 0 ? r.items : []), () => undefined);
    };
    load();
    const t = setInterval(load, 60000);
    document.addEventListener('visibilitychange', load);
    return () => { live = false; clearInterval(t); document.removeEventListener('visibilitychange', load); };
  }, []);
  return items;
}
