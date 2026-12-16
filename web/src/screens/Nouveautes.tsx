import { Back } from '../components/ui';
import { NOTES, REPO_RELEASES, RELEASE_VERSION, type ReleaseEntry } from '../release';

const SHOWN = 5;
const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export function ReleaseList({ releases }: { releases: ReleaseEntry[] }) {
  return (
    <>
      {releases.slice(0, SHOWN).map((r) => (
        <section key={r.version} className="card release">
          <h2>Version {r.version} <span className="muted">{day(r.date)}</span></h2>
          <h3>Pour toi</h3>
          <ul>{r.eleves.map((t) => <li key={t}>{t}</li>)}</ul>
          <h3>Pour les parents</h3>
          <ul>{r.parents.map((t) => <li key={t}>{t}</li>)}</ul>
          {r.release && (
            <p className="muted"><a href={`${REPO_RELEASES}v${r.version}`} target="_blank" rel="noopener noreferrer">Détails techniques (en anglais, sur GitHub)</a></p>
          )}
        </section>
      ))}
    </>
  );
}

/** Page « Nouveautés »: lisible sans connexion, notes courtes en francais pour l'eleve et le parent. */
export function Nouveautes() {
  return (
    <main className="page">
      <Back href="#/">Retour</Back>
      <h1>Nouveautés</h1>
      <p className="muted">Tu utilises la version {RELEASE_VERSION}.</p>
      <ReleaseList releases={NOTES.releases} />
    </main>
  );
}
