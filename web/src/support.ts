// Contexte d'un signalement (« Signaler un probleme »): MINIMAL, liste fermee identique a `BugReportRequest` du contrat.
// Jamais: photos, texte de cours, questions, reponses, titres, identifiants d'objets, e-mail, surnom, identifiant de connexion.
import type { Described } from './errors';
import type { BugReportRequest } from './types';

/** Route sans identifiant: seul le premier segment est garde (`#/cours/01ABC...?x=1` -> `/cours/:id`). */
export function screenOf(hash: string): string {
  const path = hash.replace(/^#/, '').split(/[?#]/)[0];
  const [first, ...rest] = path.split('/').filter(Boolean);
  const name = (first ?? '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 30);
  return `/${name}${rest.length ? '/:id' : ''}`;
}

/** Famille de navigateur et de systeme, sans version fine (« Chrome Android »). */
export function browserOf(ua: string): string {
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod/i.test(ua) ? 'iOS' : /Windows/i.test(ua) ? 'Windows' : /Mac OS X|Macintosh/i.test(ua) ? 'macOS' : /Linux|X11/i.test(ua) ? 'Linux' : 'autre';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'navigateur';
  return `${br} ${os}`;
}

export function buildReport(d: Described | undefined, comment: string, env: { hash: string; ua: string; now: Date; version: string }): BugReportRequest {
  const c = comment.trim();
  return {
    ...(d ? { errorCode: d.code } : {}),
    ...(d?.status !== undefined ? { status: d.status } : {}),
    ...(d?.requestId ? { requestId: d.requestId } : {}),
    screen: screenOf(env.hash),
    appVersion: /^[A-Za-z0-9._-]{1,40}$/.test(env.version) ? env.version : 'inconnue',
    browser: browserOf(env.ua),
    at: env.now.toISOString(),
    ...(c ? { comment: c.slice(0, 500) } : {}),
  };
}
