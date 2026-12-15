import {
  Award, BookOpen, Calculator, Camera, Check, ChevronRight, ClipboardList, Compass, FileText, Flame, FlaskConical, Folder,
  Gamepad2, Globe2, Hourglass, House, Languages, Lightbulb, Link2, Lock, Pencil, Plus, Search, Sparkles, Sprout, Star,
  Target, Trophy, X, Zap, BookCheck, Flag, Shapes, FolderOpen, type LucideIcon,
} from 'lucide-react';

/** Une seule bibliotheque d'icones (Lucide, licence ISC, embarquee au build: aucun appel reseau). Jamais d'emoji. */
const ICONS = {
  home: House, courses: BookOpen, scan: Camera, tests: ClipboardList, game: Trophy, flame: Flame, pages: FileText, folder: Folder,
  folderOpen: FolderOpen, play: Gamepad2, pencil: Pencil, link: Link2, check: Check, cross: X, award: Award, lock: Lock,
  hourglass: Hourglass, plus: Plus, bulb: Lightbulb, star: Star, zap: Zap, target: Target, sparkles: Sparkles, next: ChevronRight,
  read: BookCheck, flag: Flag, compass: Compass, maths: Calculator, physique: FlaskConical, svt: Sprout, histoire: Globe2,
  francais: Languages, search: Search, other: Shapes,
} satisfies Record<string, LucideIcon>;
export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 20, className = '' }: { name: IconName; size?: number; className?: string }) {
  const I = ICONS[name];
  return <I className={`ic ${className}`.trim()} size={size} strokeWidth={2.4} aria-hidden="true" focusable="false" />;
}

/** Icone de chaque badge (remplace les emojis de game.ts). */
export const BADGE_ICON: Record<string, IconName> = {
  premier_scan: 'scan', serie_7: 'flame', serie_30: 'flame', cent_bonnes_reponses: 'target', serie_parfaite_x5: 'star',
  chasseur_d_erreurs: 'search', explorateur: 'compass', maitre_maths: 'maths', maitre_physique: 'physique', maitre_svt: 'svt',
  maitre_histoire_geo: 'histoire', maitre_francais: 'francais',
};

const SUBJECT_ICON: Record<string, IconName> = { maths: 'maths', physique: 'physique', svt: 'svt', histoire_geo: 'histoire', francais: 'francais' };
export const subjectIcon = (s?: string): IconName => SUBJECT_ICON[s ?? ''] ?? 'other';
