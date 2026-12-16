import { useApp } from '../app-context';
import { stageName } from '../game';
import { Icon, subjectIcon } from './Icon';

/** Images illustrees (rendu 3D doux, generees en local, detourees, webp). Voir docs/DESIGN3-assets.md pour la fabrication. */
const FILES = import.meta.glob('../assets/art/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const art = (name: string): string | undefined => FILES[`../assets/art/${name}.webp`];

export type Mood = 'neutre' | 'content' | 'triste' | 'fete';
const MOOD_LABEL: Record<Mood, string> = { neutre: 'calme', content: 'content', triste: 'un peu triste', fete: 'en fête' };

interface Props { stage: number; size?: number; sleeping?: boolean; label?: boolean; mood?: Mood; decorative?: boolean }

/**
 * Mascotte: un personnage illustre. 5 stades d'evolution (image par stade) et 4 expressions (neutre, content, triste, fete) a chaque stade
 * (a partir du stade 2: l'œuf n'a pas de visage).
 */
export function Mascot({ stage, size = 160, sleeping = false, label = true, mood, decorative = false }: Props) {
  const s = Math.min(5, Math.max(1, stage));
  // Expression: une image par stade (stage-N-<mood>), le stade 3 (jeune monstre) a les images de base (mood-<mood>); « content » (et « fete » hors stade 3) = l'image du stade, deja souriante.
  const moodSrc = mood && mood !== 'content' && s >= 2 ? (s === 3 ? art(`mood-${mood}`) : art(`stage-${s}-${mood}`)) : undefined;
  const src = moodSrc ?? art(`stage-${s}`);
  const alt = `Mascotte : ${stageName(s)}${mood ? `, ${MOOD_LABEL[mood]}` : ''}${sleeping ? ', endormie' : ''}`;
  return (
    <figure data-stage={s} className={`mascot${sleeping ? ' mascot-sleep' : ''}${mood ? ` mascot-${mood}` : ''}`} style={{ width: size }}>
      {src ? <img src={src} width={size} height={size} alt={decorative ? '' : alt} decoding="async" /> : <span role={decorative ? undefined : 'img'} aria-label={decorative ? undefined : alt} aria-hidden={decorative || undefined}><Icon name="sparkles" size={size / 2} /></span>}
      {label && <figcaption>{stageName(s)}</figcaption>}
    </figure>
  );
}

/** Pastille d'une matiere: illustration 3D si elle existe, sinon l'icone Lucide, sur la couleur de la matiere. */
export function SubjectArt({ subject, size = 56 }: { subject?: string; size?: number }) {
  const key = subject && ['maths', 'physique', 'svt', 'histoire_geo', 'francais'].includes(subject) ? subject : 'autre';
  const src = art(`subject-${key}`);
  return (
    <span className={`sart sart-${key}`} style={{ width: size, height: size }} aria-hidden="true">
      {src ? <img src={src} width={size} height={size} alt="" decoding="async" loading="lazy" /> : <Icon name={subjectIcon(subject)} size={size * 0.5} />}
    </span>
  );
}

/** Mascotte au stade de l'eleve connecte (du stade 2 au 5: l'œuf n'a pas de visage, on le remplace par le bebe pour les expressions). */
export function PlayerMascot(props: Omit<Props, 'stage'>) {
  const { progress } = useApp();
  return <Mascot {...props} stage={Math.max(2, Math.min(5, progress?.stage ?? 3))} />;
}
