// limits=off (dev): limites du partage coupees (5 par eleve, 10 par famille, 10 creations par jour, suspension a 3 signalements). Par defaut elles restent actives.
import { afterEach, describe, expect, it } from 'vitest';
import { keys } from '../../../shared/ddb/keys.js';
import { deleteMine } from './manage.js';
import { openShare, reportShare } from './public.js';
import { create, fails, make, student } from './testkit.js';

const five = (ids: string[]) => ids.slice(0, 5);
const off = () => {
  process.env.QCM_LIMITS_DISABLED = 'true';
};
afterEach(() => {
  delete process.env.QCM_LIMITS_DISABLED;
});

describe('partage avec limits=off', () => {
  it('par defaut (variable absente): le sixieme lien est refuse', async () => {
    const { k, paidIds } = await make();
    for (let i = 0; i < 5; i++) await create(k, five(paidIds), { title: `Titre ${'abcde'[i]}x` });
    await fails(create(k, five(paidIds)), 429, 'plafond_partages');
  });
  it('variable a une autre valeur que true: limites actives', async () => {
    process.env.QCM_LIMITS_DISABLED = 'false';
    const { k, paidIds } = await make();
    for (let i = 0; i < 5; i++) await create(k, five(paidIds), { title: `Titre ${'abcde'[i]}x` });
    await fails(create(k, five(paidIds)), 429, 'plafond_partages');
  });
  it('limits=off: plus de 5 liens par eleve, plus de 10 par famille (emplacements au-dela, comptes)', async () => {
    off();
    const { k, paidIds } = await make();
    for (let i = 0; i < 12; i++) await create(k, five(paidIds), { title: `Titre ${'abcdefghijkl'[i]}x` });
    expect((await k.db.query('STUDENT#stu1', 'SHAREREF#')).length).toBe(12);
    expect((await k.db.query('FAMILY#fam1', 'SHARESLOT#')).length).toBe(12);
    expect(await k.db.get(keys.shareRef('stu1', 12))).toBeTruthy();
  });
  it('limits=off: plus de limite de 10 creations par jour (liens revoques compris)', async () => {
    off();
    const { k, paidIds } = await make();
    for (let i = 0; i < 12; i++) await deleteMine(k.ctx, student, (await create(k, five(paidIds))).shareId);
  });
  it('par defaut: 3 signalements suspendent le lien; limits=off: il reste ouvert (signalements comptes)', async () => {
    const a = await make();
    const s1 = await create(a.k, five(a.paidIds));
    for (let i = 0; i < 3; i++) await reportShare(a.k.ctx, s1.token, 'inapproprie');
    await fails(openShare(a.k.ctx, s1.token), 404, 'lien_indisponible');

    off();
    const b = await make();
    const s2 = await create(b.k, five(b.paidIds));
    for (let i = 0; i < 4; i++) await reportShare(b.k.ctx, s2.token, 'inapproprie');
    expect(await openShare(b.k.ctx, s2.token)).toMatchObject({ title: expect.any(String) });
  });
});
