// limits=off: interrupteur unique (dev seulement). Par defaut les plafonds et quotas restent actifs; le suivi du cout reste ecrit.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CostBlockedError, JobBudgetExceededError, invokeModel, type CostStore, type ModelPort } from './bedrock.js';
import { costGateFor, type CostTotals } from './cost.js';
import { limitsOff, UNLIMITED_EUR } from './limits.js';
import { DEV_TRIAL_CAP_EUR, jobCapEur, revisionCapEur } from './names.js';
import { memoryQuotaDb, reservePages } from './quota.js';

const ARN = 'arn:aws:bedrock:eu-west-3:123456789012:application-inference-profile/abc';
const store = (monthEur: number, totalEur = monthEur): CostStore & { added: number } => {
  const s = { monthEur, totalEur, added: 0 };
  return { get added() { return s.added; }, read: async () => ({ monthEur: s.monthEur, totalEur: s.totalEur }) as CostTotals, add: async (e) => { s.added += e; s.monthEur += e; s.totalEur += e; return { monthEur: s.monthEur, totalEur: s.totalEur }; } };
};
const port = (): ModelPort & { calls: number } => {
  const p = { calls: 0, converse: async () => (p.calls++, { text: 'ok', usage: { inputTokens: 1000, outputTokens: 10 } }) };
  return p;
};
const base = { model: 'haiku-5.5' as const, jobId: 'j1', step: 'extract', request: { modelArn: ARN, prompt: 'x', maxTokens: 10 }, jobSpentEur: 0, retryDelaysMs: [0, 0, 0] };
const scope = { familyId: 'f1', studentId: 's1', month: '2026-12', studentLimit: 2, familyLimit: 5 };

let saved: Record<string, string | undefined>;
beforeEach(() => {
  saved = { QCM_ENV: process.env.QCM_ENV, QCM_LIMITS_DISABLED: process.env.QCM_LIMITS_DISABLED };
  process.env.QCM_ENV = 'dev';
  delete process.env.QCM_LIMITS_DISABLED;
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k];
  else process.env[k] = v;
});
const off = () => {
  process.env.QCM_LIMITS_DISABLED = 'true';
};

describe('interrupteur', () => {
  it('actif par defaut; coupe seulement en dev et seulement sur la valeur exacte true', () => {
    expect(limitsOff('dev')).toBe(false);
    for (const v of ['false', '1', 'TRUE', 'yes', '']) {
      process.env.QCM_LIMITS_DISABLED = v;
      expect(limitsOff('dev'), v).toBe(false);
    }
    off();
    expect(limitsOff('dev')).toBe(true);
    expect(limitsOff()).toBe(true); // lit QCM_ENV
    expect(limitsOff('prod')).toBe(false); // garde en profondeur: la prod ignore la variable
    process.env.QCM_ENV = 'prod';
    expect(limitsOff()).toBe(false);
  });
});

describe('plafonds de cout bloquants', () => {
  it('seuils mensuels et cumul dev: bloquent par defaut, ne bloquent plus avec limits=off; la prod reste bloquee', () => {
    expect(costGateFor('dev', { monthEur: 0, totalEur: DEV_TRIAL_CAP_EUR })).toBe('stop_all');
    expect(costGateFor('dev', { monthEur: 99, totalEur: 99 })).toBe('block_new');
    expect(costGateFor('dev', { monthEur: 0, totalEur: Number.NaN })).toBe('stop_all');
    off();
    expect(costGateFor('dev', { monthEur: 0, totalEur: DEV_TRIAL_CAP_EUR })).toBe('ok');
    expect(costGateFor('dev', { monthEur: 99, totalEur: 99 })).toBe('ok');
    expect(costGateFor('prod', { monthEur: 18, totalEur: 18 })).toBe('stop_all');
  });
  it('invokeModel: CostBlockedError par defaut; avec limits=off l appel passe et le compteur est ecrit (suivi garde)', async () => {
    const p1 = port();
    await expect(invokeModel({ ...base, store: store(0, DEV_TRIAL_CAP_EUR), port: p1 })).rejects.toBeInstanceOf(CostBlockedError);
    expect(p1.calls).toBe(0);
    off();
    const s = store(0, DEV_TRIAL_CAP_EUR);
    const p2 = port();
    const r = await invokeModel({ ...base, store: s, port: p2 });
    expect(p2.calls).toBe(1);
    expect(r.counted).toBe(true);
    expect(s.added).toBeGreaterThan(0);
  });
  it('invokeModel: JobBudgetExceededError par defaut (0,25 EUR); avec limits=off le plafond par job ne bloque plus', async () => {
    await expect(invokeModel({ ...base, store: store(0), port: port(), jobSpentEur: 0.25 })).rejects.toBeInstanceOf(JobBudgetExceededError);
    off();
    await expect(invokeModel({ ...base, store: store(0), port: port(), jobSpentEur: 0.25 })).resolves.toMatchObject({ counted: true });
  });
  it('en prod, la variable ne change rien (CostBlockedError et JobBudgetExceededError restent)', async () => {
    process.env.QCM_ENV = 'prod';
    off();
    await expect(invokeModel({ ...base, store: store(18), port: port() })).rejects.toBeInstanceOf(CostBlockedError);
    await expect(invokeModel({ ...base, store: store(0), port: port(), jobSpentEur: 0.25 })).rejects.toBeInstanceOf(JobBudgetExceededError);
  });
  it('plafonds de budget par job et par modification: valeurs normales par defaut, illimites avec limits=off', () => {
    expect(jobCapEur(1)).toBe(0.25);
    expect(revisionCapEur()).toBe(0.1);
    off();
    expect(jobCapEur(1)).toBe(UNLIMITED_EUR);
    expect(revisionCapEur()).toBe(UNLIMITED_EUR);
  });
});

describe('quota de pages', () => {
  it('reservePages refuse au-dela de la limite par defaut; sans application (enforce=false) il reserve et les compteurs restent justes', async () => {
    const db = memoryQuotaDb();
    expect(await reservePages(db, scope, 2)).toBe(true);
    expect(await reservePages(db, scope, 1)).toBe(false);
    expect(await reservePages(db, scope, 1, false)).toBe(true);
    const k = [...db.items.values()].find((i) => String(i.SK).startsWith('QUOTA#') && !String(i.PK).includes('FAMILY#f1#') && i.limite === 2);
    expect(k).toMatchObject({ reserve: 3, restant: -1 });
  });
});
