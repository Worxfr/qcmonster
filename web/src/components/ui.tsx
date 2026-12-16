import type { ReactNode } from 'react';
import { signOut } from '../auth';
import { describedOf, shortRequestId } from '../errors';
import { CLAIM_LABEL, VALIDATED_PILL } from '../game';
import { ReportProblem } from './ReportProblem';
import { Icon, type IconName } from './Icon';
import type { Claim } from '../types';

export function Pill({ status, validated }: { status: Claim['status']; validated?: boolean }) {
  const l = validated && status === 'non_verifiable' ? VALIDATED_PILL : CLAIM_LABEL[status];
  if (!l) return null;
  return (
    <span className={`pill ${l.cls}`}>
      <Icon name={l.icon} size={14} /> {l.text}
    </span>
  );
}

/**
 * Bandeau d'erreur. Si le texte vient du catalogue (`errMsg`), le code `QCM-XXX-NN` et l'identifiant de requete (8 caracteres) s'affichent discretement dessous.
 * `full`: l'erreur remplace tout l'ecran; le bandeau propose alors toujours une issue (Reessayer si `onRetry`, Recharger, Se reconnecter, Retour a l'accueil).
 */
export function ErrorBox({ message, full, onRetry }: { message: string | null; full?: boolean; onRetry?: () => void }) {
  if (!message) return null;
  const d = describedOf(message);
  const rid = shortRequestId(d?.requestId);
  return (
    <>
      <p role="alert" className="error">{message}</p>
      {d && (
        <p className="err-code" aria-label={`Code de l'erreur ${d.code}${rid ? `, requête ${rid}` : ''}`}>
          <span aria-hidden="true">{d.code}{rid ? ` · ${rid}` : ''}</span>
        </p>
      )}
      {full && (
        <div className="err-actions">
          {onRetry && (!d || d.actions.includes('retry')) && <button className="btn" onClick={onRetry}>Réessayer</button>}
          {d?.actions.includes('reload') && <button className="btn" onClick={() => window.location.reload()}>Recharger la page</button>}
          {d?.actions.includes('login') && <button className="btn" onClick={signOut}>Se reconnecter</button>}
          <a className="btn btn-ghost" href="#/">Retour à l'accueil</a>
          {d?.actions.includes('report') && <ReportProblem described={d} />}
        </div>
      )}
    </>
  );
}

export function Loading({ text = 'Chargement…' }: { text?: string }) {
  return <p role="status" className="muted">{text}</p>;
}

export function Bar({ pct, label }: { pct: number; label: string }) {
  return (
    <div className="bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
      <div className="bar-fill" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="card">
      {title && <h2>{title}</h2>}
      {children}
    </section>
  );
}

/** Lien « retour » en haut d'un ecran (remplace le « ‹ » en texte). */
export function Back({ href, children }: { href: string; children: ReactNode }) {
  return <p className="back-row"><a className="back" href={href}><Icon name="back" size={18} />{children}</a></p>;
}

/** En-tete d'ecran: pastille d'icone, titre, phrase d'aide. */
export function PageHead({ icon, title, sub, tone }: { icon: IconName; title: string; sub?: ReactNode; tone?: 'brand' | 'sun' | 'ok' | 'rose' | 'cyan' }) {
  return (
    <header className={`pagehead tone-${tone ?? 'brand'}`}>
      <span className="pagehead-ico"><Icon name={icon} size={30} /></span>
      <div>
        <h1>{title}</h1>
        {sub && <p className="pagehead-sub">{sub}</p>}
      </div>
    </header>
  );
}

/** Pastille d'information avec icone (le sens est dans l'icone et le mot, jamais dans la couleur seule). */
export function Chip({ icon, children, soft }: { icon: IconName; children: ReactNode; soft?: boolean }) {
  return <span className={`chip${soft ? ' chip-soft' : ''}`}><Icon name={icon} size={16} />{children}</span>;
}
