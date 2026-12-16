import { Mascot } from './Mascot';

/** Logo de l'en-tete: la tete du monstre et le mot-symbole. */
export function Logo() {
  return (
    <span className="logo">
      <Mascot stage={3} mood="content" size={36} label={false} decorative />
      QCMonster
    </span>
  );
}
