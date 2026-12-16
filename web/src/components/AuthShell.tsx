import type { ReactNode } from 'react';
import { Mascot, type Mood } from './Mascot';

/**
 * Cadre commun des ecrans hors connexion (connexion, inscription, activation, mot de passe oublie, politique):
 * un bandeau de marque avec la mascotte, puis une carte. Sur PC, le bandeau passe a gauche.
 * Sur l'ecran de connexion (titre « QCMonster »), le mot-symbole du bandeau est le titre de la page.
 */
export function AuthShell({ stage, mood, title, lead, wide, children }: { stage: number; mood?: Mood; title: string; lead?: string; wide?: boolean; children: ReactNode }) {
  const brandIsTitle = title === 'QCMonster';
  return (
    <main className={`auth${wide ? ' auth-wide' : ''}`}>
      <div className="auth-hero">
        <Mascot stage={stage} mood={mood ?? (stage >= 2 ? 'content' : undefined)} size={190} label={false} decorative />
        {brandIsTitle ? <h1 className="auth-brand">QCMonster</h1> : <p className="auth-brand" aria-hidden="true">QCMonster</p>}
        <p className="auth-tag" aria-hidden={brandIsTitle ? undefined : true}>Scanne ton cours, deviens plus fort.</p>
      </div>
      <div className="auth-card">
        {!brandIsTitle && <h1>{title}</h1>}
        {lead && !brandIsTitle && <p className="lead">{lead}</p>}
        {children}
      </div>
    </main>
  );
}
