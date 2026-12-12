// Interrupteur limits=off (dev seulement): defaut = limites actives; en prod, la synthese est refusee.
import { describe, expect, it } from 'vitest';
import { Template } from 'aws-cdk-lib/assertions';
process.env.QCM_NO_AUTORUN = '1';
process.env.CDK_CONTEXT_JSON = JSON.stringify({ webOrigin: 'https://front.example.invalid' });
const { buildApp } = await import('../bin/app.js');
import { stackName, type Env } from '../../shared/names.js';

const STACKS = ['pipeline', 'verify', 'game', 'exo'];
const WEB = { webOrigin: 'https://front.example.invalid' };
type Fn = { Properties: { FunctionName?: string; Environment?: { Variables: Record<string, unknown> } } };

/** Variables d'environnement de chaque fonction du produit. */
function envVars(env: Env, context?: Record<string, string>): Record<string, Record<string, unknown>> {
  const app = buildApp(env, 'test@example.invalid', { ...WEB, ...context });
  const out: Record<string, Record<string, unknown>> = {};
  for (const s of STACKS) {
    const t = Template.fromStack(app.node.findChild(stackName(env, s)) as never);
    for (const f of Object.values(t.findResources('AWS::Lambda::Function')) as Fn[]) {
      if (f.Properties.FunctionName?.startsWith('qcm-')) out[f.Properties.FunctionName] = f.Properties.Environment?.Variables ?? {};
    }
  }
  return out;
}

describe('limits=off', () => {
  it('par defaut: aucune fonction ne porte QCM_LIMITS_DISABLED (dev et prod)', () => {
    for (const env of ['dev', 'prod'] as Env[]) {
      const all = envVars(env);
      expect(Object.keys(all).length).toBeGreaterThan(10);
      for (const v of Object.values(all)) expect(v).not.toHaveProperty('QCM_LIMITS_DISABLED');
    }
  });
  it('dev avec limits=off: toutes les fonctions du produit portent QCM_LIMITS_DISABLED=true', () => {
    const all = envVars('dev', { limits: 'off' });
    expect(Object.keys(all).length).toBeGreaterThan(10);
    for (const [name, v] of Object.entries(all)) expect(v, name).toMatchObject({ QCM_LIMITS_DISABLED: 'true' });
  });
  it('prod avec limits=off: la synthese leve une erreur', () => {
    expect(() => buildApp('prod', 'test@example.invalid', { ...WEB, limits: 'off' })).toThrow(/limits=off/);
  });
  it('valeur inconnue: erreur', () => {
    expect(() => buildApp('dev', 'test@example.invalid', { ...WEB, limits: 'maybe' })).toThrow(/limits/);
  });
  it("le suivi du cout reste avec limits=off: l'alarme et l'e-mail du compteur sont synthetises", () => {
    const t = Template.fromStack(buildApp('dev', 'test@example.invalid', { ...WEB, limits: 'off' }).node.findChild(stackName('dev', 'budget')) as never);
    t.resourceCountIs('AWS::CloudWatch::Alarm', 1);
    t.resourceCountIs('AWS::SNS::Topic', 1);
  });
});
