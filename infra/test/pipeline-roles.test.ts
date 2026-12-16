// #109: sur le gabarit SYNTHETISE (dev et prod), `pipeline-role` et `pipeline-trigger-role` ont EXACTEMENT les droits DynamoDB de shared/pipeline-access.ts: une instruction par verbe,
// `dynamodb:LeadingKeys` (et `Null` a faux) sur les partitions declarees, rien sur SHARE#, INVITE#, ACTIVATION#, PASSAGE#, CLAIMCACHE#, pas de DeleteItem, pas de joker.
// Le test d'API api/src/pipeline/pipeline-access.test.ts verifie l'autre sens (les etapes ne touchent que ce qui est declare).
import { describe, expect, it } from 'vitest';
import { Template } from 'aws-cdk-lib/assertions';
process.env.QCM_NO_AUTORUN = '1';
process.env.CDK_CONTEXT_JSON = JSON.stringify({ webOrigin: 'https://front.example.invalid' });
const { buildApp } = await import('../bin/app.js');
import { PARTITIONS_FORBIDDEN, PIPELINE_ACCESS, type PipelineRole } from '../../shared/pipeline-access.js';
import { ENVS } from '../../shared/names.js';

type Stmt = { Effect: string; Action: string | string[]; Resource?: unknown; Condition?: Record<string, Record<string, unknown>> };
type Res = { Type: string; Properties: Record<string, unknown> };
const list = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const acts = (s: Stmt) => list(s.Action).map(String);
const ACTION = { get: 'dynamodb:GetItem', query: 'dynamodb:Query', put: 'dynamodb:PutItem', update: 'dynamodb:UpdateItem', batch: 'dynamodb:BatchWriteItem' } as const;
const NAME: Record<PipelineRole, string> = { pipeline: 'pipeline-role', trigger: 'pipeline-trigger-role' };

function statementsOf(env: (typeof ENVS)[number], roleName: string): Stmt[] {
  const app = buildApp(env, 'test@example.invalid');
  const all: Record<string, Res> = {};
  for (const c of app.node.children.filter((x) => 'templateOptions' in x)) Object.assign(all, (Template.fromStack(c as unknown as Parameters<typeof Template.fromStack>[0]).toJSON() as { Resources: Record<string, Res> }).Resources);
  const id = Object.entries(all).find(([, r]) => r.Type === 'AWS::IAM::Role' && r.Properties.RoleName === roleName)?.[0];
  if (!id) throw new Error(`role ${roleName} absent`);
  return Object.values(all).filter((r) => r.Type === 'AWS::IAM::Policy' && (r.Properties.Roles as { Ref: string }[]).some((x) => x.Ref === id)).flatMap((r) => (r.Properties.PolicyDocument as { Statement: Stmt[] }).Statement).filter((s) => s.Effect === 'Allow');
}

for (const env of ENVS) {
  describe(`#109 (${env}): droits DynamoDB synthetises des roles du pipeline`, () => {
    for (const role of ['pipeline', 'trigger'] as const) {
      it(`${NAME[role]}: exactement shared/pipeline-access.ts, LeadingKeys partout, aucune partition du partage, d'invitation, d'activation ni de verification`, () => {
        const ddb = statementsOf(env, `qcm-${env}-${NAME[role]}`).filter((s) => acts(s).some((a) => a.startsWith('dynamodb:')));
        const granted = new Map<string, Set<string>>();
        for (const s of ddb) {
          expect(acts(s), 'une action par instruction').toHaveLength(1);
          expect(acts(s)[0]).not.toMatch(/\*/);
          expect(JSON.stringify(s.Resource)).not.toMatch(/"\*"/);
          const keys = list(s.Condition?.['ForAllValues:StringLike']?.['dynamodb:LeadingKeys'] as string[] | undefined).map(String);
          expect(keys.length, `${acts(s)[0]}: instruction DynamoDB sans LeadingKeys`).toBeGreaterThan(0);
          expect(s.Condition?.Null?.['dynamodb:LeadingKeys'], 'sans Null a faux, une requete sans cle passe').toBe('false');
          for (const k of keys) {
            expect(k, 'motif trop large').not.toBe('*');
            for (const bad of PARTITIONS_FORBIDDEN) expect(k.startsWith(bad) || bad.startsWith(k.replace(/\*$/, '')), `${k} atteint ${bad}`).toBe(false);
          }
          granted.set(acts(s)[0], new Set([...(granted.get(acts(s)[0]) ?? []), ...keys]));
        }
        const expected = new Map<string, Set<string>>();
        for (const verb of Object.keys(ACTION) as (keyof typeof ACTION)[]) {
          const keys = PIPELINE_ACCESS[role][verb].map((p) => (p === 'COST#' ? `COST#${env}` : `${p}*`));
          if (keys.length) expected.set(ACTION[verb], new Set(keys));
        }
        expect([...granted.keys()].sort(), 'actions accordees != actions declarees (pas de DeleteItem)').toEqual([...expected.keys()].sort());
        for (const [a, keys] of expected) expect([...granted.get(a)!].sort(), `partitions de ${a}`).toEqual([...keys].sort());
      });
    }
    it('pipeline-role: COST#<env> est limite a l\'element de cet environnement (lecture et compteur), jamais COST#*', () => {
      const st = statementsOf(env, `qcm-${env}-pipeline-role`).filter((s) => (JSON.stringify(s.Condition) ?? '').includes('COST#'));
      expect(st.length).toBeGreaterThan(0);
      for (const s of st) expect(list(s.Condition!['ForAllValues:StringLike']['dynamodb:LeadingKeys'] as string[])).toEqual([`COST#${env}`]);
    });
  });
}
