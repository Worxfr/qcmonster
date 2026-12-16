import bundled from './release-notes.json';

/** Une version annoncee. `release`: la release GitHub existe (a passer a true dans la PR de notes suivante, une fois publiee). */
export interface ReleaseEntry {
  version: string;
  date: string;
  eleves: string[];
  parents: string[];
  release?: boolean;
}
export interface ReleaseNotes { releases: ReleaseEntry[] }

export const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
export const REPO_RELEASES = 'https://github.com/Worxfr/qcmonster/releases/tag/';
const SEEN_KEY = 'qcm.release.seen';

const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === 'string' && s.length > 0 && s.length <= 140);

/** Valide un contenu inconnu (reponse reseau): renvoie null si ce n'est pas un fichier de notes conforme (ex. le index.html du fallback SPA). */
export function parseNotes(raw: unknown): ReleaseNotes | null {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as ReleaseNotes).releases)) return null;
  const out: ReleaseEntry[] = [];
  for (const r of (raw as ReleaseNotes).releases) {
    if (!r || typeof r !== 'object' || typeof r.version !== 'string' || !SEMVER.test(r.version) || typeof r.date !== 'string' || !strings(r.eleves) || !strings(r.parents)) return null;
    out.push({ version: r.version, date: r.date, eleves: r.eleves, parents: r.parents, release: r.release === true });
  }
  return out.length ? { releases: out } : null;
}

/** Compare deux versions semver, numeriquement (0.10.0 > 0.9.0). */
export function cmpVersion(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  return 0;
}

export const NOTES: ReleaseNotes = parseNotes(bundled) ?? { releases: [] };
/** Version annoncee de cette application (premiere entree du fichier). */
export const RELEASE_VERSION: string = NOTES.releases[0]?.version ?? '0.0.0';

/** Les versions plus recentes que `than`, de la plus recente a la plus ancienne. */
export const newerThan = (notes: ReleaseNotes, than: string) => notes.releases.filter((r) => cmpVersion(r.version, than) > 0);

/**
 * Notes du site deploye, lues en direct (le code en cours ne connait pas les notes de la version qui arrive).
 * Meme origine. Un fichier absent donne `index.html` avec le code 200 (fallback SPA): seul un JSON conforme est accepte.
 */
export async function fetchLiveNotes(): Promise<ReleaseNotes | null> {
  try {
    const r = await fetch('/release-notes.json', { cache: 'no-store' });
    if (!r.ok || !/json/i.test(r.headers.get('content-type') ?? '')) return null;
    return parseNotes(await r.json());
  } catch {
    return null;
  }
}

/** Compare la version vue la derniere fois (stockee dans le navigateur) a la version courante. `true` = a annoncer une fois. */
export function takeNewVersionNotice(current = RELEASE_VERSION): boolean {
  try {
    const seen = localStorage.getItem(SEEN_KEY);
    if (seen === current) return false;
    localStorage.setItem(SEEN_KEY, current);
    return seen !== null && SEMVER.test(seen) && cmpVersion(current, seen) > 0;
  } catch {
    return false;
  }
}
