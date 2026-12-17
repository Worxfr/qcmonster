import { useApp } from '../app-context';
import { Icon } from '../components/Icon';
import { LoginIdCard } from '../components/LoginIdCard';
import { Mascot } from '../components/Mascot';
import { ReportProblem } from '../components/ReportProblem';
import { Back } from '../components/ui';
import { SHARE_ENABLED } from '../env';
import { RELEASE_VERSION } from '../release';

/** « Mon profil »: surnom et identifiant de connexion, en lecture seule (seul le parent change le surnom ou l'identifiant). */
export function Profile() {
  const { me, progress } = useApp();
  return (
    <div className="profile">
      <Back href="#/">Retour</Back>
      <section className="card profile-card">
        <Mascot stage={progress?.stage ?? 2} size={130} label={false} mood={(progress?.stage ?? 2) >= 2 ? 'content' : undefined} />
        <h1>Mon profil</h1>
        <p className="profile-name">Ton surnom : <strong>{me.displayName ?? me.pseudo ?? '—'}</strong></p>
        {me.loginId ? <LoginIdCard loginId={me.loginId} label="Ton identifiant pour te connecter" /> : <p>Demande ton identifiant à ton parent.</p>}
        <p className="muted">Tu t'en sers avec ton mot de passe. Pour changer ton surnom ou ton identifiant, demande à ton parent.</p>
        <ReportProblem label="Un problème ? Signale-le" />
        <p className="muted">Version {RELEASE_VERSION} · <a href="#/nouveautes">Nouveautés</a></p>
        {SHARE_ENABLED && <a className="btn btn-big btn-ghost" href="#/partages"><Icon name="link" size={20} /> Mes liens de partage</a>}
      </section>
    </div>
  );
}
