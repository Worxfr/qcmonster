import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { parse } from 'yaml';
process.env.QCM_NO_AUTORUN = '1';
process.env.CDK_CONTEXT_JSON = JSON.stringify({ webOrigin: 'https://front.example.invalid' }); // prod exige webOrigin

const { buildApp } = await import('../bin/app.js');
const { ROUTES, ApiStack } = await import('../lib/api-stack.js');
import { App } from 'aws-cdk-lib';
import { webOriginFor } from '../lib/data-stack.js';
import { ENVS, stackName } from '../../shared/names.js';

const tpl = (env: (typeof ENVS)[number], s: string) => {
  const app = buildApp(env, 'test@example.invalid');
  return Template.fromStack(app.node.findChild(stackName(env, s)) as never);
};

describe('Data', () => {
  const t = tpl('dev', 'data');
  it('table qcm-dev: PK/SK, GSI1, TTL, pas de PITR', () => {
    t.hasResourceProperties('AWS::DynamoDB::Table', {
      TableName: 'qcm-dev',
      KeySchema: [{ AttributeName: 'PK', KeyType: 'HASH' }, { AttributeName: 'SK', KeyType: 'RANGE' }],
      GlobalSecondaryIndexes: [Match.objectLike({ IndexName: 'GSI1' })],
      TimeToLiveSpecification: { AttributeName: 'ttl', Enabled: true },
      PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: false },
    });
  });
  it('scans: expiration 1 jour, acces public bloque', () => {
    t.hasResourceProperties('AWS::S3::Bucket', {
      LifecycleConfiguration: { Rules: [Match.objectLike({ ExpirationInDays: 1, Status: 'Enabled' })] },
      PublicAccessBlockConfiguration: Match.objectLike({ BlockPublicAcls: true, RestrictPublicBuckets: true }),
    });
  });
  it('coffre: lecture refusee a toute identite sauf le role d\'evaluation', () => {
    const policies = t.findResources('AWS::S3::BucketPolicy');
    const stmts = Object.values(policies).flatMap((p) => (p as { Properties: { PolicyDocument: { Statement: Record<string, unknown>[] } } }).Properties.PolicyDocument.Statement);
    const deny = stmts.find((s) => s.Sid === 'OnlyEvalRoleReads') as { Effect: string; Condition: { ArnNotLike: Record<string, unknown> } };
    expect(deny.Effect).toBe('Deny');
    expect(JSON.stringify(deny.Condition.ArnNotLike)).toContain('qcm-dev-eval-role');
  });
  it('coffre conserve a la suppression de la stack', () => {
    const vaults = Object.values(t.findResources('AWS::S3::Bucket', { DeletionPolicy: 'Retain' }));
    expect(vaults).toHaveLength(1);
  });
});

describe('Models', () => {
  for (const env of ENVS) {
    it(`${env}: 2 profils d'application copies de profils systeme UE`, () => {
      const t = tpl(env, 'models');
      const profiles = Object.values(t.findResources('AWS::Bedrock::ApplicationInferenceProfile')) as { Properties: { InferenceProfileName: string; ModelSource: unknown } }[];
      expect(profiles.map((p) => p.Properties.InferenceProfileName).sort()).toEqual([`qcm-${env}-haiku`, `qcm-${env}-sonnet`]);
      expect(JSON.stringify(profiles[0].Properties.ModelSource)).toContain('inference-profile/eu.anthropic.');
    });
  }
});

describe('Api', () => {
  const spec = parse(readFileSync(new URL('../../shared/contract/openapi.yaml', import.meta.url), 'utf8')) as { paths: Record<string, Record<string, unknown>> };
  const contract = Object.entries(spec.paths).flatMap(([p, ops]) => Object.keys(ops).map((m) => `${m.toUpperCase()} ${p}`)).sort();
  it('la table ROUTES couvre exactement les routes du contrat', () => {
    expect(ROUTES.map((r) => r.route).sort()).toEqual(contract);
  });
  const t = tpl('dev', 'api');
  const PUBLIC = ['POST /activation', 'POST /shares/open', 'POST /shares/report'];
  it('chaque route est protegee par l\'autorisateur JWT, sauf les trois routes publiques (activation, ouverture et signalement d\'un partage)', () => {
    const routes = Object.values(t.findResources('AWS::ApiGatewayV2::Route')) as { Properties: { AuthorizationType: string; RouteKey: string } }[];
    expect(routes).toHaveLength(contract.length);
    expect(routes.filter((r) => r.Properties.AuthorizationType === 'NONE').map((r) => r.Properties.RouteKey).sort()).toEqual([...PUBLIC].sort());
    for (const r of routes) expect(r.Properties.AuthorizationType).toBe(PUBLIC.includes(r.Properties.RouteKey) ? 'NONE' : 'JWT');
  });
  it('routes publiques du partage (S1): limite propre a chaque route, et fournies par S1-A (owner game)', () => {
    const open = ROUTES.find((r) => r.route === 'POST /shares/open')!;
    const report = ROUTES.find((r) => r.route === 'POST /shares/report')!;
    expect([open.throttle, report.throttle]).toEqual([{ rate: 3, burst: 6 }, { rate: 1, burst: 3 }]);
    expect([open.public, report.public]).toEqual([true, true]);
    for (const r of ROUTES.filter((x) => x.handler.startsWith('shares-'))) expect(r.owner).toBe('game');
  });
  it('CORS restreint a une origine, jamais *', () => {
    t.hasResourceProperties('AWS::ApiGatewayV2::Api', { CorsConfiguration: Match.objectLike({ AllowOrigins: ['https://front.example.invalid'] }) });
  });
  it('CORS expose x-request-id et apigw-requestid: sans cela le navigateur ne peut pas lire l\'identifiant de requete (support)', () => {
    t.hasResourceProperties('AWS::ApiGatewayV2::Api', { CorsConfiguration: Match.objectLike({ ExposeHeaders: Match.arrayWith(['x-request-id', 'apigw-requestid']) }) });
  });
  it('limitation definie pour chaque route', () => {
    const stage = Object.values(t.findResources('AWS::ApiGatewayV2::Stage'))[0] as { Properties: { RouteSettings: Record<string, unknown> } };
    expect(Object.keys(stage.Properties.RouteSettings).sort()).toEqual(contract);
    // CloudFormation exige des noms de champs en PascalCase (un nom en camelCase fait echouer le deploiement)
    expect(stage.Properties.RouteSettings['POST /scans']).toEqual({ ThrottlingRateLimit: 2, ThrottlingBurstLimit: 5 });
  });
  it('l\'etape depend de toutes les routes (sinon CloudFormation refuse les reglages par route)', () => {
    const tj = t.toJSON().Resources as Record<string, { Type: string; DependsOn?: string[] }>;
    const stage = Object.values(tj).find((r) => r.Type === 'AWS::ApiGatewayV2::Stage')!;
    const routeIds = Object.entries(tj).filter(([, r]) => r.Type === 'AWS::ApiGatewayV2::Route').map(([id]) => id);
    expect(routeIds.length).toBe(contract.length);
    for (const id of routeIds) expect(stage.DependsOn).toContain(id);
  });
  it('les squelettes repondent 501', () => {
    // Toutes les routes ont maintenant un proprietaire de lot: on force `skeleton` pour tester le mecanisme.
    const app = new App({ context: { webOrigin: 'https://front.example.invalid' } });
    const sk = new ApiStack(app, 'api-skeleton-test', { envName: 'dev', routes: ROUTES.map((r) => ({ ...r, owner: 'skeleton' as const })) });
    Template.fromStack(sk).hasResourceProperties('AWS::Lambda::Function', { Code: { ZipFile: Match.stringLikeRegexp('statusCode: 501') } });
  });
});

describe('webOrigin', () => {
  it('prod sans contexte: erreur; dev sans contexte: localhost', () => {
    const saved = process.env.CDK_CONTEXT_JSON;
    delete process.env.CDK_CONTEXT_JSON;
    try {
      expect(() => webOriginFor(new App(), 'prod')).toThrow(/webOrigin/);
      expect(webOriginFor(new App(), 'dev')).toBe('http://localhost:5173');
    } finally {
      process.env.CDK_CONTEXT_JSON = saved;
    }
  });
});

describe('role d\'evaluation', () => {
  it('confiance limitee au role de deploiement, pas au root du compte', () => {
    const t = tpl('dev', 'data');
    const role = Object.values(t.findResources('AWS::IAM::Role')).find((r) => (r as { Properties: { RoleName?: string } }).Properties.RoleName === 'qcm-dev-eval-role') as { Properties: { AssumeRolePolicyDocument: unknown } };
    const doc = JSON.stringify(role.Properties.AssumeRolePolicyDocument);
    expect(doc).toContain('role/QCMonster-GitHubActions-Deploy');
    expect(doc).not.toContain(':root');
  });
});

describe('Api: mecanisme owner', () => {
  it('une ligne non skeleton ne cree ni fonction ni permission, mais garde route, autorisateur et limitation', () => {
    const app = new App({ context: { webOrigin: 'https://front.example.invalid' } });
    const routes = ROUTES.map((r) => ({ ...r, owner: r.handler === 'scans-create' ? ('pipeline' as const) : ('skeleton' as const) }));
    const st = new ApiStack(app, 'api-owner-test', { envName: 'dev', routes });
    const t = Template.fromStack(st);
    const fnNames = Object.values(t.findResources('AWS::Lambda::Function')).map((f) => (f as { Properties: { FunctionName: string } }).Properties.FunctionName);
    expect(fnNames).not.toContain('qcm-dev-scans-create');
    expect(fnNames).toContain('qcm-dev-family-read'); // reste un squelette
    const perms = JSON.stringify(t.findResources('AWS::Lambda::Permission'));
    expect(perms).not.toContain('scans-create');
    const stage = Object.values(t.findResources('AWS::ApiGatewayV2::Stage'))[0] as { Properties: { RouteSettings: Record<string, unknown> } };
    expect(stage.Properties.RouteSettings['POST /scans']).toBeDefined();
    expect(JSON.stringify(t.findResources('AWS::ApiGatewayV2::Integration'))).toContain('qcm-dev-scans-create');
    const route = Object.values(t.findResources('AWS::ApiGatewayV2::Route')).find((r) => (r as { Properties: { RouteKey: string } }).Properties.RouteKey === 'POST /scans') as { Properties: { AuthorizationType: string } };
    expect(route.Properties.AuthorizationType).toBe('JWT');
  });
});

describe('Data: evenements S3', () => {
  it('EventBridge active sur le bucket des scans', () => {
    tpl('dev', 'data').hasResourceProperties('Custom::S3BucketNotifications', { NotificationConfiguration: { EventBridgeConfiguration: {} } });
  });
});
