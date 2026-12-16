import { describe, expect, it, vi } from 'vitest';
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda';
import type { Key } from '../../../shared/ddb/keys.js';
import { BUG_MAIL_WINDOW_S, BUG_PER_DAY, BUG_TTL_S, createBugReport, listBugReports, maskComment, parseBug, type BugDb, type BugDeps } from './bugreport.js';
import type { Auth } from '../lib/http.js';
import { handler as listHandler } from '../handlers/bugreport-list.js';

const k = (key: Key) => `${key.PK}|${key.SK}`;
function fakeDb() {
  const items: (Key & Record<string, unknown>)[] = [];
  const counters = new Map<string, number>();
  const mail = { at: -1e9, pending: 0 };
  const db: BugDb = {
    async put(i) { items.push(i); },
    async bump(key, max) { const n = counters.get(k(key)) ?? 0; if (n >= max) return false; counters.set(k(key), n + 1); return true; },
    async mailSlot(_k, nowS, windowS) { if (mail.at < nowS - windowS) { const missed = mail.pending; mail.at = nowS; mail.pending = 0; return { send: true, missed }; } mail.pending++; return { send: false, missed: 0 }; },
    async queryDay(day) { return items.filter((i) => i.PK === `BUGREPORT#${day}`); },
  };
  return { db, items, counters };
}
const T0 = new Date('2026-12-16T20:00:00.000Z');
function setup(over: Partial<BugDeps> = {}) {
  const f = fakeDb();
  const sent: { subject: string; message: string }[] = [];
  let n = 0;
  let now = T0;
  const deps: BugDeps = { db: f.db, env: 'dev', now: () => now, newRef: () => `abc${String(n++).padStart(3, '0')}`, notify: async (subject, message) => { sent.push({ subject, message }); }, enabled: true, ...over };
  return { ...f, deps, sent, at: (d: Date) => { now = d; } };
}
const eleve: Auth = { sub: 'sub-eleve-1', username: 'stu1', role: 'eleve', familyId: 'fam-secrete-1' };
const body = { errorCode: 'QCM-NET-01', status: 0, screen: '/cours/:id', appVersion: '047a9ca', requestId: 'AbCd1234=', browser: 'Chrome Android', at: '2026-12-16T20:00:00.000Z', comment: 'ça ne marche pas' };

describe('createBugReport', () => {
  it('valeurs decidees par le proprietaire: 5 par jour, 90 jours, un e-mail par 10 minutes', () => {
    expect(BUG_PER_DAY).toBe(5);
    expect(BUG_TTL_S).toBe(90 * 86_400);
    expect(BUG_MAIL_WINDOW_S).toBe(600);
  });
  it('stocke le contexte minimal, 90 jours, sans identifiant de compte ni de famille lisible', async () => {
    const s = setup();
    const r = await createBugReport(s.deps, eleve, parseBug(body));
    expect(r.ref).toMatch(/^r-[a-z0-9]{6}$/);
    expect(s.items).toHaveLength(1);
    const it = s.items[0];
    expect(it.PK).toBe('BUGREPORT#2026-12-16');
    expect(it.ttl).toBe(Math.floor(T0.getTime() / 1000) + BUG_TTL_S);
    expect(it.role).toBe('eleve');
    const dump = JSON.stringify(it);
    for (const secret of ['sub-eleve-1', 'stu1', 'fam-secrete-1']) expect(dump).not.toContain(secret);
    expect(Object.keys(it).sort()).toEqual(['PK', 'SK', 'appVersion', 'at', 'browser', 'clientAt', 'comment', 'errorCode', 'family', 'ref', 'requestId', 'role', 'screen', 'status', 'ttl']);
  });
  it('journaux: ni le commentaire, ni l\'adresse saisie, ni le jeton, ni l\'ecran ne sont ecrits; seuls step et status', async () => {
    const out: string[] = [];
    const spy = vi.spyOn(process.stdout, 'write').mockImplementation((s) => (out.push(String(s)), true));
    try {
      const s = setup();
      await createBugReport(s.deps, eleve, parseBug({ ...body, comment: 'mon mail marie@example.com et mon secret CARAMEL' }));
      const bad = setup({ notify: async () => { throw new Error('SNS: CARAMEL'); } });
      await createBugReport(bad.deps, eleve, parseBug({ ...body, comment: 'CARAMEL' }));
    } finally {
      spy.mockRestore();
    }
    const text = out.join('');
    expect(text.length).toBeGreaterThan(0);
    for (const secret of ['CARAMEL', 'marie', 'example.com', 'sub-eleve-1', 'fam-secrete-1', '/cours/:id', 'AbCd1234']) expect(text).not.toContain(secret);
    expect(out.every((l) => Object.keys(JSON.parse(l)).every((k) => ['ts', 'step', 'status'].includes(k)))).toBe(true);
  });
  it('404 tant que la fonction est fermee, rien n\'est ecrit', async () => {
    const s = setup({ enabled: false });
    await expect(createBugReport(s.deps, eleve, parseBug(body))).rejects.toMatchObject({ status: 404 });
    expect(s.items).toHaveLength(0);
  });
  it('le role vient du jeton: sans role ou sans famille, 403', async () => {
    const s = setup();
    await expect(createBugReport(s.deps, { sub: 'x', username: 'x', familyId: 'f' }, parseBug(body))).rejects.toMatchObject({ status: 403 });
    await expect(createBugReport(s.deps, { sub: 'x', username: 'x', role: 'parent' }, parseBug(body))).rejects.toMatchObject({ status: 403 });
    await expect(createBugReport(s.deps, { ...eleve, role: 'parent' }, parseBug(body))).resolves.toBeDefined();
    expect(s.items.map((i) => i.role)).toEqual(['parent']);
  });
  it(`plafond de ${BUG_PER_DAY} par jour et par compte (429 plafond_signalements), un autre compte n'est pas touche`, async () => {
    const s = setup();
    for (let i = 0; i < BUG_PER_DAY; i++) await createBugReport(s.deps, eleve, parseBug(body));
    await expect(createBugReport(s.deps, eleve, parseBug(body))).rejects.toMatchObject({ status: 429, code: 'plafond_signalements' });
    expect(s.items).toHaveLength(BUG_PER_DAY);
    await expect(createBugReport(s.deps, { ...eleve, sub: 'autre' }, parseBug(body))).resolves.toBeDefined();
    s.at(new Date('2026-12-17T08:00:00.000Z'));
    await expect(createBugReport(s.deps, eleve, parseBug(body))).resolves.toBeDefined();
  });
  it('e-mail: un par fenetre, puis le suivant annonce les signalements regroupes; un echec d\'envoi ne perd pas le signalement', async () => {
    const s = setup();
    await createBugReport(s.deps, eleve, parseBug(body));
    await createBugReport(s.deps, { ...eleve, sub: 'b' }, parseBug(body));
    await createBugReport(s.deps, { ...eleve, sub: 'c' }, parseBug(body));
    expect(s.sent).toHaveLength(1);
    expect(s.sent[0].subject).toBe('[QCMonster dev] Signalement QCM-NET-01 r-abc000');
    s.at(new Date(T0.getTime() + (BUG_MAIL_WINDOW_S + 1) * 1000));
    await createBugReport(s.deps, { ...eleve, sub: 'd' }, parseBug(body));
    expect(s.sent).toHaveLength(2);
    expect(s.sent[1].message).toContain('2 autre(s) signalement(s)');
    const bad = setup({ notify: async () => { throw new Error('SNS indisponible'); } });
    await expect(createBugReport(bad.deps, eleve, parseBug(body))).resolves.toBeDefined();
    expect(bad.items).toHaveLength(1);
  });
});

describe('parseBug (liste fermee)', () => {
  it.each([
    ['photo', { photo: 'data:image/png;base64,AAAA' }],
    ['texte de cours', { courseText: 'La photosynthese...' }],
    ['identifiant de cours', { coursId: '01JEXAMPLE0DOC0000000000AA' }],
    ['code mal forme', { errorCode: 'erreur' }],
    ['commentaire trop long', { comment: 'x'.repeat(501) }],
    ['ecran avec identifiant', { screen: '/cours/01JEXAMPLE0DOC0000000000AA' }],
    ['ecran avec parametre', { screen: '/cours?x=1' }],
    ['statut hors plage', { status: 700 }],
  ])('refuse %s (400)', (_n, extra) => {
    expect(() => parseBug({ ...body, ...extra })).toThrow(expect.objectContaining({ status: 400 }));
  });
  it('accepte un corps vide', () => {
    expect(parseBug({})).toEqual({});
  });
});

describe('maskComment', () => {
  it('remplace adresses e-mail, numeros et liens, garde le reste', () => {
    expect(maskComment('ecris a marie.dupont@example.com ou au 06 12 34 56 78')).toBe('ecris a [masqué] ou au [masqué]');
    expect(maskComment('voir https://exemple.fr/x?y=1 merci')).toBe('voir [masqué] merci');
    expect(maskComment('le bouton ne marche pas')).toBe('le bouton ne marche pas');
  });
  it('est applique au commentaire stocke ET a l\'e-mail', async () => {
    const s = setup();
    await createBugReport(s.deps, eleve, parseBug({ ...body, comment: 'mon mail: a@b.fr' }));
    expect(s.items[0].comment).toBe('mon mail: [masqué]');
    expect(s.sent[0].message).not.toContain('a@b.fr');
  });
});

describe('listBugReports et handler admin', () => {
  it('liste un jour; jour invalide: 400', async () => {
    const s = setup();
    await createBugReport(s.deps, eleve, parseBug(body));
    const r = await listBugReports(s.deps, '2026-12-16');
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).not.toHaveProperty('family');
    expect(r.items[0]).not.toHaveProperty('PK');
    expect((await listBugReports(s.deps, undefined)).day).toBe('2026-12-16');
    for (const bad of ['2026-13-45', 'hier', '2026-12-16; DROP']) await expect(listBugReports(s.deps, bad)).rejects.toMatchObject({ status: 400 });
  });
  it('un non-administrateur recoit 403 avant tout appel AWS', async () => {
    const ev = (groups: string[]) => ({ requestContext: { authorizer: { jwt: { claims: { sub: 's', 'cognito:groups': groups } } } }, queryStringParameters: { day: '2026-12-16' } }) as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
    for (const g of [[], ['parent'], ['eleve']]) expect(await listHandler(ev(g))).toMatchObject({ statusCode: 403 });
  });
});
