import {
  Award, BookOpen, Camera, Check, ChevronRight, ClipboardList, Flame, FileText, Folder, Gamepad2, Hourglass, House,
  Lightbulb, Link2, Lock, Pencil, Plus, Snowflake, Sparkles, Star, Target, Trophy, X, Zap, Compass, Calculator,
  FlaskConical, Sprout, Globe2, Search, Languages, BookCheck, Flag, type LucideIcon,
} from 'lucide-react';

/** Une seule bibliotheque d'icones (Lucide, licence ISC, embarquee au build: aucun appel reseau). Jamais d'emoji. */
const ICONS = {
  home: House, courses: BookOpen, scan: Camera, tests: ClipboardList, game: Trophy, flame: Flame, pages: FileText, folder: Folder,
  play: Gamepad2, pencil: Pencil, link: Link2, check: Check, cross: X, award: Award, freeze: Snowflake, lock: Lock, hourglass: Hourglass,
  plus: Plus, bulb: Lightbulb, star: Star, zap: Zap, target: Target, sparkles: Sparkles, next: ChevronRight, read: BookCheck, flag: Flag,
  compass: Compass, maths: Calculator, physique: FlaskConical, svt: Sprout, histoire: Globe2, francais: Languages, search: Search,
} satisfies Record<string, LucideIcon>;
export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 20, className = '' }: { name: IconName; size?: number; className?: string }) {
  const I = ICONS[name];
  return <I className={`ic ${className}`.trim()} size={size} aria-hidden="true" focusable="false" />;
}

/** Icone de chaque badge (remplace les emojis de game.ts). */
export const BADGE_ICON: Record<string, IconName> = {
  premier_scan: 'scan', serie_7: 'flame', serie_30: 'flame', cent_bonnes_reponses: 'target', serie_parfaite_x5: 'star',
  chasseur_d_erreurs: 'search', explorateur: 'compass', maitre_maths: 'maths', maitre_physique: 'physique', maitre_svt: 'svt',
  maitre_histoire_geo: 'histoire', maitre_francais: 'francais',
};

/** Petit monstre du logo. */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <path d="M6 14 Q6 5 16 5 Q26 5 26 14 V22 Q26 27 21 27 H11 Q6 27 6 22 Z" fill="currentColor" />
      <path d="M9 7 L7 2 L13 5 Z M23 7 L25 2 L19 5 Z" fill="currentColor" />
      <circle cx="12.5" cy="14" r="3.2" fill="#fff" /><circle cx="19.5" cy="14" r="3.2" fill="#fff" />
      <circle cx="13" cy="14.4" r="1.5" fill="#1f2937" /><circle cx="20" cy="14.4" r="1.5" fill="#1f2937" />
      <path d="M11.5 20 Q16 24 20.5 20" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" />
    </svg>
  );
}
