import { api } from '../api';
import { useApp } from '../app-context';
import { Icon } from '../components/Icon';
import { Mascot } from '../components/Mascot';
import { Chip, ErrorBox, Loading } from '../components/ui';
import { BADGES, STAGES, badgeLabel, levelProgress } from '../game';
import { useLoad } from '../hooks';

export function Game() {
  const { progress, earnedBadges, me } = useApp();
  const lb = useLoad(() => api.leaderboard(), []);
  if (!progress) return <Loading />;
  const lp = levelProgress(progress.xp, progress.level);
  const owned = Array.from(new Set([...(progress.badges ?? []), ...earnedBadges]));
  const todo = BADGES.filter((b) => !owned.includes(b.id));
  return (
    <div className="gamepage">
      <section className="hero hero-game" aria-label="Mon niveau">
        <div className="hero-top">
          <div className="hero-text">
            <h1>Niveau {progress.level}</h1>
            <p className="hero-level"><strong>{progress.xp} XP</strong></p>
            <div className="xpbar" role="progressbar" aria-label="Progression vers le niveau suivant" aria-valuemin={0} aria-valuemax={100} aria-valuenow={lp.pct}>
              <div className="xpbar-fill" style={{ width: `${Math.max(lp.pct, 6)}%` }} />
            </div>
            <p className="hero-next">Encore {lp.remaining} XP pour le niveau {progress.level + 1}.</p>
          </div>
          <Mascot stage={progress.stage} size={150} label={false} mood={progress.stage >= 2 ? 'content' : undefined} />
        </div>
        <ul className="hero-stats">
          <li><Icon name="flame" size={22} /><strong>{progress.streakDays}</strong><span>{progress.streakDays > 1 ? 'jours' : 'jour'} de série</span></li>
          <li><Icon name="freeze" size={22} /><strong>{progress.freezes}</strong><span>{progress.freezes > 1 ? 'gels' : 'gel'}</span></li>
        </ul>
        <p className="hero-rule" id="streak-rule">Un jour compte dans ta série dès que tu gagnes 30 XP dans la journée. Un gel sauve ta série si tu rates un jour (tu en reçois 2 par mois, et tu peux en garder 2 au maximum).</p>
      </section>

      <section className="card" aria-labelledby="stades-h">
        <h2 id="stades-h">Les stades du monstre</h2>
        <ol className="stages">
          {STAGES.map((s) => (
            <li key={s.stage} aria-current={s.stage === progress.stage ? 'true' : undefined} className={s.stage === progress.stage ? 'on' : s.stage > progress.stage ? 'locked' : 'past'}>
              <span className="stage-pic"><Mascot stage={s.stage} size={84} label={false} decorative /></span>
              <span className="stage-name">{s.name}</span>
              <span className="muted stage-lv">{s.levels}</span>
              {s.stage === progress.stage && <span className="stage-here"><Icon name="check" size={14} /> Toi</span>}
              {s.stage > progress.stage && <span className="stage-here stage-lock"><Icon name="lock" size={14} /> À venir</span>}
            </li>
          ))}
        </ol>
      </section>

      <section className="card" aria-labelledby="badges-h">
        <h2 id="badges-h">Mes badges ({owned.length})</h2>
        <ul className="badges">
          {owned.map((id) => {
            const b = BADGES.find((x) => x.id === id);
            return <li key={id} className="got"><span className="badge-ico"><Icon name={b?.icon ?? 'award'} size={26} /></span><span className="badge-name">{badgeLabel(id)}</span></li>;
          })}
          {todo.map((b) => (
            <li key={b.id} className="todo" data-badge={b.id}>
              <span className="badge-ico"><Icon name={b.icon} size={26} /><span className="badge-lock" aria-hidden="true"><Icon name="lock" size={13} /></span></span>
              <span className="badge-name">{b.label}<span className="sr-only"> : à gagner</span></span>
              <span className="muted badge-hint">{b.hint}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card" aria-labelledby="class-h">
        <h2 id="class-h">Classement de la famille{lb.data ? ` · ${lb.data.week}` : ''}</h2>
        {lb.loading && <Loading />}
        <ErrorBox message={lb.error} />
        {lb.data && (
          <ol className="board">
            {[...lb.data.entries].sort((a, b) => b.xp - a.xp).map((e, i) => (
              <li key={e.studentId} className={e.studentId === me.studentId ? 'me' : ''}>
                <span className={`rank rank-${i + 1}`}>{i === 0 ? <Icon name="crown" size={18} /> : i + 1}</span>
                <span className="grow">{e.pseudo}<br /><span className="muted">{e.activeDays} jour{e.activeDays > 1 ? 's' : ''} actif{e.activeDays > 1 ? 's' : ''}</span></span>
                <Chip icon="zap">{e.xp} XP</Chip>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
