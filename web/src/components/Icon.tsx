import {
  Award, BadgeCheck, BookCheck, BookOpen, Brain, Calculator, Camera, Check, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, CircleHelp,
  CircleX, ClipboardList, Clock, Compass, Copy, Crown, Download, Eye, FileText, Flag, Flame, FlaskConical, Folder, FolderOpen, Gamepad2,
  Gem, Globe2, Hourglass, House, Image, ImagePlus, Languages, Layers, Lightbulb, Link2, Lock, LogOut, Mail, MessageCircle, Pencil,
  PencilLine, PartyPopper, Plus, RefreshCw, Rocket, Scissors, Search, Share2, ShieldCheck, Shapes, Snowflake, Sparkles, Sprout, Star,
  Target, Trash2, TrendingUp, Trophy, TriangleAlert, Undo2, Users, User, X, Zap, LifeBuoy, KeyRound, CalendarDays, Info, Footprints, type LucideIcon,
} from 'lucide-react';

/** Une seule bibliotheque d'icones (Lucide, licence ISC, embarquee au build: aucun appel reseau). Jamais d'emoji. */
const ICONS = {
  home: House, courses: BookOpen, scan: Camera, tests: ClipboardList, game: Trophy, flame: Flame, pages: FileText, folder: Folder,
  folderOpen: FolderOpen, play: Gamepad2, pencil: Pencil, edit: PencilLine, link: Link2, check: Check, cross: X, award: Award, lock: Lock,
  hourglass: Hourglass, clock: Clock, plus: Plus, bulb: Lightbulb, star: Star, zap: Zap, target: Target, sparkles: Sparkles, next: ChevronRight,
  back: ChevronLeft, read: BookCheck, flag: Flag, compass: Compass, maths: Calculator, physique: FlaskConical, svt: Sprout, histoire: Globe2,
  francais: Languages, search: Search, other: Shapes, download: Download, share: Share2, trash: Trash2, image: Image, addImage: ImagePlus,
  alert: TriangleAlert, info: Info, ok: CircleCheck, bad: CircleX, warn: CircleAlert, help: CircleHelp, chat: MessageCircle, refresh: RefreshCw,
  shield: ShieldCheck, scissors: Scissors, rocket: Rocket, user: User, users: Users, chart: TrendingUp, eye: Eye, copy: Copy, party: PartyPopper,
  lifebuoy: LifeBuoy, undo: Undo2, freeze: Snowflake, crown: Crown, gem: Gem, badge: BadgeCheck, brain: Brain, layers: Layers, logout: LogOut,
  mail: Mail, key: KeyRound, calendar: CalendarDays, steps: Footprints,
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
