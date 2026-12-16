import { describe, expect, it } from 'vitest';
import { BugReportRequestSchema } from '../../shared/contract/generated/schemas';
import { browserOf, buildReport, screenOf } from './support';

describe('screenOf: route sans identifiant', () => {
  it.each([
    ['#/cours/01JEXAMPLE0DOC0000000000AA', '/cours/:id'],
    ['#/cours/abc?x=1#y', '/cours/:id'],
    ['#/docs', '/docs'],
    ['#/', '/'],
    ['', '/'],
    ['#/Partager/D1/etape', '/partager/:id'],
    ['#/<script>', '/script'],
  ])('%s -> %s', (hash, out) => expect(screenOf(hash)).toBe(out));
});

describe('browserOf: famille sans version', () => {
  it('reconnait les navigateurs courants et ne garde aucune version', () => {
    expect(browserOf('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36')).toBe('Chrome Android');
    expect(browserOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1')).toBe('Safari iOS');
    expect(browserOf('Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0')).toBe('Firefox Linux');
    expect(browserOf('inconnu')).toBe('navigateur autre');
  });
});

describe('buildReport: contexte minimal', () => {
  const env = { hash: '#/cours/ABCDEFGHIJKLMNOPQRSTUVWXYZ', ua: 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36', now: new Date('2026-12-16T20:00:00Z'), version: '047a9ca' };
  it('ne contient que des champs du contrat et passe la validation stricte du serveur', () => {
    const r = buildReport({ code: 'QCM-NET-01', message: 'Texte du cours secret', actions: ['retry'], requestId: 'AbCd1234=', status: 0 }, '  ça plante  ', env);
    expect(Object.keys(r).sort()).toEqual(['appVersion', 'at', 'browser', 'comment', 'errorCode', 'requestId', 'screen', 'status']);
    expect(JSON.stringify(r)).not.toContain('secret');
    expect(JSON.stringify(r)).not.toContain('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    expect(BugReportRequestSchema.strict().safeParse(r).success).toBe(true);
    expect(r.comment).toBe('ça plante');
  });
  it('sans erreur ni commentaire: seulement ecran, version, navigateur, heure; commentaire coupe a 500', () => {
    expect(Object.keys(buildReport(undefined, '   ', env)).sort()).toEqual(['appVersion', 'at', 'browser', 'screen']);
    expect(buildReport(undefined, 'x'.repeat(900), env).comment).toHaveLength(500);
    expect(buildReport(undefined, '', { ...env, version: 'v 1; DROP' }).appVersion).toBe('inconnue');
  });
});
