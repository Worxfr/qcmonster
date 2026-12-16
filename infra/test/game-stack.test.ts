import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Template } from 'aws-cdk-lib/assertions';
process.env.QCM_NO_AUTORUN = '1';
process.env.CDK_CONTEXT_JSON = JSON.stringify({ webOrigin: 'https://front.example.invalid' });
const { buildApp } = await import('../bin/app.js');
const { ROUTES, HANDLER_LOT } = await import('../lib/api-stack.js');
const { GAME_HANDLERS } = await import('../lib/game-stack.js');
import { processingRoleNames, stackName, type Env } from '../../shared/names.js';

type Stmt = { Effect: string; Action: string | string[]; Resource: unknown };
const tpl = (env: Env) => Template.fromStack(buildApp(env, 'test@example.invalid').node.findChild(stackName(env, 'game')) as never);
const actions = (s: Stmt) => ([] as string[]).concat(s.Action);

/** Instructions IAM par role (role -> instructions). */
function statementsByRole(t: Template): Record<string, Stmt[]> {
  const out: Record<string, Stmt[]> = {};
  const roleNames: Record<string, string> = {};
  for (const [id, r] of Object.entries(t.findResources('AWS::IAM::Role'))) roleNames[id] = (r as { Properties: { RoleName: string } }).Properties.RoleName;
  for (const p of Object.values(t.findResources('AWS::IAM::Policy')) as { Properties: { Roles?: { Ref: string }[]; PolicyDocument: { Statement: Stmt[] } } }[]) {
    const name = roleNames[p.Properties.Roles?.[0]?.Ref as string];
    (out[name] ??= []).push(...p.Properties.PolicyDocument.Statement);
  }
  return out;
}

describe.each(['dev', 'prod'] as Env[])('GameStack (%s)', (env) => {
  const t = tpl(env);
  const fns = Object.values(t.findResources('AWS::Lambda::Function')) as { Properties: Record<string, unknown> }[];

  it('une fonction par handler du lot L3, nommee comme le veut la stack Api', () => {
    const names = fns.map((f) => f.Properties.FunctionName as string).sort();
    expect(names).toEqual(GAME_HANDLERS.map((h) => `qcm-${env}-${h.name}`).sort());
    // Les handlers du lot sont exactement ceux que la table ROUTES attribue a L3 et a E1 (les fonctions `exo-gen`, `copie-correct` et `copie-fail` sont dans la stack Exo).
    const l3 = [...new Set(ROUTES.map((r) => r.handler).filter((h) => HANDLER_LOT[h] === 'L3' || HANDLER_LOT[h] === 'E1' || HANDLER_LOT[h] === 'S1' || HANDLER_LOT[h] === 'BR' || HANDLER_LOT[h] === 'V1'))].sort();
    expect(GAME_HANDLERS.map((h) => h.name).sort()).toEqual(l3);
    for (const f of fns) {
      expect(f.Properties).toMatchObject({ Runtime: 'nodejs22.x', Architectures: ['arm64'] });
      expect((f.Properties.Environment as { Variables: Record<string, unknown> }).Variables).toMatchObject({ QCM_ENV: env, TABLE_NAME: `qcm-${env}` });
    }
  });

  it('S1-A: les huit fonctions du partage sont FERMEES par defaut (SHARE_PUBLIC_ENABLED=false), dev comme prod; les autres n\'ont pas la variable', () => {
    for (const f of fns) {
      const name = String(f.Properties.FunctionName);
      const vars = (f.Properties.Environment as { Variables: Record<string, unknown> }).Variables;
      if (name.startsWith(`qcm-${env}-shares-`)) expect(vars.SHARE_PUBLIC_ENABLED, name).toBe('false');
      else expect(vars, name).not.toHaveProperty('SHARE_PUBLIC_ENABLED');
    }
    expect(fns.filter((f) => String(f.Properties.FunctionName).startsWith(`qcm-${env}-shares-`))).toHaveLength(8);
  });

  it('S1 ouverture: SHARE_PUBLIC_ENABLED vaut true sur les huit fonctions seulement avec -c sharePublicEnabled=true; toute autre valeur reste fermee', () => {
    const vars = (ctx?: Record<string, string>) => {
      const x = Template.fromStack(buildApp(env, 'test@example.invalid', ctx).node.findChild(stackName(env, 'game')) as never);
      return (Object.values(x.findResources('AWS::Lambda::Function')) as { Properties: { FunctionName: string; Environment: { Variables: Record<string, unknown> } } }[])
        .filter((f) => f.Properties.FunctionName.startsWith(`qcm-${env}-shares-`)).map((f) => f.Properties.Environment.Variables.SHARE_PUBLIC_ENABLED);
    };
    expect(vars({ sharePublicEnabled: 'true' })).toEqual(Array(8).fill('true'));
    for (const v of ['false', 'TRUE', '1', '']) expect(vars({ sharePublicEnabled: v }), v).toEqual(Array(8).fill('false'));
  });

  it('V1: les trois fonctions de validation sont FERMEES par defaut (VALIDATION_ENABLED=false), dev comme prod; seule la valeur exacte `true` ouvre', () => {
    const vars = (ctx?: Record<string, string>) => {
      const x = Template.fromStack(buildApp(env, 'test@example.invalid', ctx).node.findChild(stackName(env, 'game')) as never);
      return (Object.values(x.findResources('AWS::Lambda::Function')) as { Properties: { FunctionName: string; Environment: { Variables: Record<string, unknown> } } }[])
        .filter((f) => f.Properties.FunctionName.startsWith(`qcm-${env}-validation-`)).map((f) => f.Properties.Environment.Variables.VALIDATION_ENABLED);
    };
    expect(vars()).toEqual(Array(3).fill('false'));
    expect(vars({ validationEnabled: 'true' })).toEqual(Array(3).fill('true'));
    for (const v of ['false', 'TRUE', '1', '']) expect(vars({ validationEnabled: v }), v).toEqual(Array(3).fill('false'));
    for (const f of fns) if (!String(f.Properties.FunctionName).includes('-validation-')) expect((f.Properties.Environment as { Variables: Record<string, unknown> }).Variables, String(f.Properties.FunctionName)).not.toHaveProperty('VALIDATION_ENABLED');
  });

  it('V1: le role `validate` n\'ecrit ni DOC# ni FAMILY#, n\'a aucun droit Bedrock ni S3, et ne lance que validated-gen', () => {
    const st = statementsByRole(t)[`qcm-${env}-game-validate-role`];
    const writes = st.filter((s) => actions(s).some((a) => /PutItem|UpdateItem|DeleteItem/.test(a)));
    for (const w of writes) {
      expect(JSON.stringify(w)).toMatch(/STUDENT#\*/);
      expect(JSON.stringify(w)).not.toMatch(/DOC#|FAMILY#/);
    }
    const inv = st.filter((s) => actions(s).includes('lambda:InvokeFunction'));
    expect(inv).toHaveLength(1);
    expect(JSON.stringify(inv[0].Resource)).toContain('validated-gen');
    expect(st.flatMap(actions).some((a) => /^(bedrock|s3):/.test(a))).toBe(false);
  });

  it('S1-A, obligation 4: chaque variable d\'environnement que le code du partage lit est posee sur CHAQUE fonction du partage (sinon 500 en prod que les tests simules ne voient pas)', () => {
    const dirs = ['../../api/src/handlers/', '../../api/src/shares/'].map((d) => new URL(d, import.meta.url));
    const files = dirs.flatMap((d) => readdirSync(d).filter((f) => /^(shares-.*|[a-z-]+)\.ts$/.test(f) && !/\.test\.ts$/.test(f) && (d.pathname.endsWith('/shares/') || f.startsWith('shares-'))).map((f) => new URL(f, d)));
    const wanted = new Set<string>();
    for (const u of files) for (const m of readFileSync(u, 'utf8').matchAll(/process\.env\.([A-Z_]+)|\bneed\('([A-Z_]+)'\)/g)) wanted.add(m[1] ?? m[2]);
    expect([...wanted].sort()).toEqual(['QCM_ENV', 'SHARE_PUBLIC_ENABLED', 'TABLE_NAME']); // toute NOUVELLE variable lue doit etre ajoutee ici ET a la fonction
    for (const f of fns.filter((x) => String(x.Properties.FunctionName).startsWith(`qcm-${env}-shares-`))) {
      const vars = (f.Properties.Environment as { Variables: Record<string, unknown> }).Variables;
      for (const w of wanted) expect(vars, `${String(f.Properties.FunctionName)}: ${w}`).toHaveProperty(w);
    }
  });

  it('invocation par l\'API de l\'environnement seulement (identifiant lu dans SSM)', () => {
    const perms = Object.values(t.findResources('AWS::Lambda::Permission')) as { Properties: { Principal: string; SourceArn: unknown } }[];
    expect(perms).toHaveLength(GAME_HANDLERS.length);
    for (const p of perms) {
      expect(p.Properties.Principal).toBe('apigateway.amazonaws.com');
      expect(JSON.stringify(p.Properties.SourceArn)).toContain('SsmParameterValue'); // l'identifiant d'API vient du parametre SSM
    }
    const params = JSON.stringify(t.toJSON().Parameters);
    expect(params).toContain(`/qcm/${env}/api/id`);
    expect(params).toContain(`/qcm/${env}/auth/userPoolId`);
  });

  it('l\'identifiant du pool et du bucket viennent de SSM, jamais ecrits en dur', () => {
    const json = JSON.stringify(t.toJSON());
    expect(json).toContain(`/qcm/${env}/data/scansBucket`);
    expect(json).not.toMatch(/eu-west-3_[A-Za-z0-9]{9}/);
  });

  it('moindre privilege: ressources nommees, jamais de joker, rien sur Bedrock, roles distincts du traitement', () => {
    const byRole = statementsByRole(t);
    expect(Object.keys(byRole).sort()).toEqual(['account', 'activation', 'admin', 'archive', 'bugReport', 'bugReportAdmin', 'copieDelete', 'copieStart', 'invite', 'loginId', 'manage', 'play', 'progress', 'read', 'readDocs', 'shareMake', 'shareManage', 'sharePublic', 'shareRead', 'shareView', 'validate'].map((k) => `qcm-${env}-game-${k}-role`).sort());
    for (const [role, stmts] of Object.entries(byRole)) {
      expect(processingRoleNames(env)).not.toContain(role);
      for (const s of stmts) {
        expect(s.Effect).toBe('Allow');
        for (const a of actions(s)) {
          expect(a, role).not.toMatch(/\*/);
          expect(a, role).not.toMatch(/^bedrock/);
        }
        expect(JSON.stringify(s.Resource), role).not.toBe('"*"');
        expect(JSON.stringify(s.Resource), role).not.toContain('"*"');
      }
    }
  });

  it('support: signalement FERME par defaut (BUGREPORT_ENABLED=false), ouvert seulement par -c bugReportEnabled=true; le sujet d\'alerte existant est reference par nom', () => {
    const post = fns.find((f) => f.Properties.FunctionName === `qcm-${env}-bugreport-post`) as { Properties: { Environment: { Variables: Record<string, unknown> } } };
    expect(post.Properties.Environment.Variables.BUGREPORT_ENABLED).toBe('false');
    expect(JSON.stringify(post.Properties.Environment.Variables.BUGREPORT_TOPIC_ARN)).toContain(`qcm-${env}-cost-alerts`);
    const open = Template.fromStack(buildApp(env, 'test@example.invalid', { bugReportEnabled: 'true' }).node.findChild(stackName(env, 'game')) as never);
    const vals = (Object.values(open.findResources('AWS::Lambda::Function')) as { Properties: { FunctionName: string; Environment: { Variables: Record<string, unknown> } } }[]).filter((f) => f.Properties.FunctionName === `qcm-${env}-bugreport-post`).map((f) => f.Properties.Environment.Variables.BUGREPORT_ENABLED);
    expect(vals).toEqual(['true']);
  });

  it('support: bugReport ecrit seulement BUGREPORT#, BUGCOUNT#, BUGMAIL# (jamais de lecture) et publie sur le seul sujet d\'alerte; bugReportAdmin lit BUGREPORT# seulement', () => {
    const byRole = statementsByRole(t);
    const st = byRole[`qcm-${env}-game-bugReport-role`].filter((s) => actions(s).some((a) => a.startsWith('dynamodb:')));
    expect(st).toHaveLength(1);
    expect(actions(st[0]).sort()).toEqual(['dynamodb:PutItem', 'dynamodb:UpdateItem']);
    expect((st[0] as unknown as { Condition: Record<string, Record<string, string[]>> }).Condition['ForAllValues:StringLike']['dynamodb:LeadingKeys'].sort()).toEqual(['BUGCOUNT#*', 'BUGMAIL#*', 'BUGREPORT#*']);
    const sns = byRole[`qcm-${env}-game-bugReport-role`].filter((s) => actions(s).some((a) => a.startsWith('sns:')));
    expect(sns.map((s) => actions(s))).toEqual([['sns:Publish']]);
    expect(JSON.stringify(sns[0].Resource)).toContain(`qcm-${env}-cost-alerts`);
    const adm = byRole[`qcm-${env}-game-bugReportAdmin-role`].filter((s) => actions(s).some((a) => a.startsWith('dynamodb:')));
    expect(adm.flatMap(actions)).toEqual(['dynamodb:Query']);
    expect((adm[0] as unknown as { Condition: Record<string, Record<string, string[]>> }).Condition['ForAllValues:StringLike']['dynamodb:LeadingKeys']).toEqual(['BUGREPORT#*']);
    for (const [r, stmts] of Object.entries(byRole)) if (!/bugReport/.test(r)) for (const s of stmts) expect(actions(s), r).not.toContain('sns:Publish');
  });

  it('DynamoDB: chaque instruction est limitee a des partitions (dynamodb:LeadingKeys)', () => {
    const byRole = statementsByRole(t);
    const leading = (k: string) => (byRole[`qcm-${env}-game-${k}-role`] ?? []).filter((s) => actions(s).some((a) => a.startsWith('dynamodb:'))).map((s) => (s as unknown as { Condition?: Record<string, Record<string, string[]>> }).Condition?.['ForAllValues:StringLike']?.['dynamodb:LeadingKeys']);
    for (const k of ['read', 'readDocs', 'progress', 'archive', 'play', 'account', 'manage', 'admin', 'activation', 'invite', 'loginId', 'copieStart', 'copieDelete']) for (const l of leading(k)) expect(l, k).toBeDefined();
    // La route publique n'atteint que les liens d'activation et la famille (lecture de l'eleve).
    expect(leading('activation').flat().sort()).toEqual(['ACTIVATION#*', 'FAMILY#*']);
    expect(leading('read').flat()).not.toContain('ACTIVATION#*');
    expect(leading('play').flat()).not.toContain('ACTIVATION#*');
    expect(leading('play').flat()).not.toContain('JOB#*');
  });

  it('droits Cognito: mot de passe seulement pour l\'activation; creation seulement pour les comptes; lecture seule n\'a rien', () => {
    const byRole = statementsByRole(t);
    const cog = (k: string) => (byRole[`qcm-${env}-game-${k}-role`] ?? []).flatMap(actions).filter((a) => a.startsWith('cognito-idp:'));
    expect(cog('activation')).toEqual(['cognito-idp:AdminSetUserPassword']);
    expect(cog('read')).toEqual([]);
    expect(cog('play')).toEqual([]);
    expect(cog('account')).toEqual(expect.arrayContaining(['cognito-idp:AdminCreateUser', 'cognito-idp:AdminAddUserToGroup', 'cognito-idp:AdminUpdateUserAttributes']));
    expect(cog('manage')).toEqual(['cognito-idp:AdminDisableUser', 'cognito-idp:AdminEnableUser', 'cognito-idp:AdminUserGlobalSignOut']);
    expect(cog('admin')).toEqual(['cognito-idp:AdminDeleteUser']);
    const all = Object.entries(byRole).flatMap(([r, s]) => s.flatMap(actions).filter((a) => a === 'cognito-idp:AdminSetUserPassword').map(() => r));
    expect(all).toEqual([`qcm-${env}-game-activation-role`]);
  });

  it('DynamoDB: la lecture seule ne peut pas ecrire; seule la suppression peut supprimer en lot', () => {
    const byRole = statementsByRole(t);
    const ddb = (k: string) => (byRole[`qcm-${env}-game-${k}-role`] ?? []).flatMap(actions).filter((a) => a.startsWith('dynamodb:'));
    expect(ddb('read')).toEqual(['dynamodb:GetItem', 'dynamodb:Query']);
    expect(ddb('play')).not.toContain('dynamodb:DeleteItem');
    expect(ddb('admin')).toContain('dynamodb:BatchWriteItem');
    expect(ddb('admin')).not.toContain('dynamodb:PutItem');
    for (const k of ['read', 'play', 'account', 'manage', 'activation']) expect(ddb(k)).not.toContain('dynamodb:BatchWriteItem');
  });

  it('A1: le role des invitations n\'a que dynamodb:PutItem sur INVITE#*, ni Cognito, ni lecture, ni autre partition', () => {
    const st = statementsByRole(t)[`qcm-${env}-game-invite-role`] ?? [];
    const ddb = st.filter((s) => actions(s).some((a) => a.startsWith('dynamodb:')));
    expect(ddb).toHaveLength(1);
    expect(actions(ddb[0])).toEqual(['dynamodb:PutItem']);
    expect((ddb[0] as unknown as { Condition: Record<string, Record<string, string[]>> }).Condition['ForAllValues:StringLike']['dynamodb:LeadingKeys']).toEqual(['INVITE#*']);
    expect(st.flatMap(actions).filter((a) => !a.startsWith('dynamodb:') && !a.startsWith('logs:'))).toEqual([]);
    const fn = (Object.values(t.findResources('AWS::Lambda::Function')) as { Properties: { FunctionName: string; Environment: { Variables: Record<string, unknown> } } }[]).find((f) => f.Properties.FunctionName === `qcm-${env}-admin-invitations`);
    expect(Object.keys(fn?.Properties.Environment.Variables ?? {}).sort()).toEqual(['QCM_ENV', 'TABLE_NAME']);
  });

  it('photos: le role de suppression ne liste et n\'efface que sous scans/', () => {
    const s3 = (statementsByRole(t)[`qcm-${env}-game-admin-role`] ?? []).filter((s) => actions(s).some((a) => a.startsWith('s3:')));
    // R1-B: + figures/ (liste du prefixe et suppression), jamais de lecture. E1: copies/ s'ajoute aux instructions de scans/ (liste avec condition de prefixe, suppression).
    expect(s3.flatMap(actions).sort()).toEqual(['s3:DeleteObject', 's3:DeleteObject', 's3:ListBucket', 's3:ListBucket']);
    expect(JSON.stringify(s3)).toContain('scans/*');
    expect(JSON.stringify(s3)).toContain('copies/*');
    expect(JSON.stringify(s3)).toContain('figures/*');
  });

  it('depend des stacks Auth, Api et Data', () => {
    const app = buildApp(env, 'test@example.invalid');
    const game = app.node.findChild(stackName(env, 'game')) as unknown as { dependencies: { stackName: string }[] };
    expect(game.dependencies.map((d) => d.stackName).sort()).toEqual(['auth', 'api', 'data'].map((s) => stackName(env, s)).sort());
  });
});

describe('Api: les routes du lot L3 pointent vers les fonctions de la stack Game', () => {
  it('les handlers en owner game: aucun squelette, une integration par handler, route d\'activation sans JWT', () => {
    const api = Template.fromStack(buildApp('dev', 'test@example.invalid').node.findChild(stackName('dev', 'api')) as never);
    const mine = new Set(GAME_HANDLERS.map((h) => h.name));
    expect(ROUTES.filter((r) => mine.has(r.handler)).every((r) => r.owner === 'game')).toBe(true);
    const skeletons = (Object.values(api.findResources('AWS::Lambda::Function')) as { Properties: { FunctionName: string } }[]).map((f) => f.Properties.FunctionName);
    for (const h of mine) expect(skeletons).not.toContain(`qcm-dev-${h}`);
    const integrations = JSON.stringify(api.findResources('AWS::ApiGatewayV2::Integration'));
    for (const h of mine) expect(integrations).toContain(`qcm-dev-${h}`);
    const routes = Object.values(api.findResources('AWS::ApiGatewayV2::Route')) as { Properties: { RouteKey: string; AuthorizationType?: string } }[];
    expect(routes.find((r) => r.Properties.RouteKey === 'POST /activation')?.Properties.AuthorizationType).toBe('NONE');
    // S1 (#34): deux routes publiques de plus (ouverture et signalement d'un partage), voir infra/test/stacks.test.ts
    expect(routes.filter((r) => r.Properties.AuthorizationType === 'NONE').map((r) => r.Properties.RouteKey).sort()).toEqual(['POST /activation', 'POST /shares/open', 'POST /shares/report']);
  });
});

describe('variables d\'environnement des handlers', () => {
  it('un handler qui construit familyDeps() recoit USER_POOL_ID; ceux qui creent un lien recoivent WEB_ORIGIN; ceux qui suppriment SCANS_BUCKET', () => {
    for (const h of GAME_HANDLERS) {
      const src = readFileSync(new URL(`../../api/src/handlers/${h.name}.ts`, import.meta.url), 'utf8');
      const needs = h.needs ?? [];
      if (/familyDeps\(/.test(src)) expect(needs, h.name).toContain('USER_POOL_ID');
      if (/createStudent|createLink/.test(src)) expect(needs, h.name).toContain('WEB_ORIGIN');
      if (/deleteStudent|deleteFamily/.test(src)) expect(needs, h.name).toContain('SCANS_BUCKET');
    }
  });
});
