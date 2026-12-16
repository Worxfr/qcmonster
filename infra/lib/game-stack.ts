import { ArnFormat, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import type { Construct } from 'constructs';
import { fileURLToPath } from 'node:url';
import { webOriginFor } from './data-stack.js';
import { e1Statements } from './e1-access.js';
import { deleteSharesStatement, shareStatements } from './share-access.js';
import { alertTopicName, copieStateMachineName, COPIES_PREFIX, EXO_FUNCTIONS, fn, FIGURES_BUCKET_PARAM, ssmParam, stackName, tableName, type Env } from '../../shared/names.js';

export interface GameStackProps extends StackProps {
  envName: Env;
}

type RoleKey = 'read' | 'readDocs' | 'progress' | 'archive' | 'play' | 'account' | 'manage' | 'admin' | 'activation' | 'invite' | 'loginId' | 'copieStart' | 'copieDelete' | 'shareMake' | 'shareManage' | 'sharePublic' | 'shareRead' | 'shareView' | 'bugReport' | 'bugReportAdmin' | 'validate';
interface HandlerDef {
  name: string;
  role: RoleKey;
  /** Variables d'environnement en plus de TABLE_NAME et QCM_ENV. */
  needs?: ('USER_POOL_ID' | 'WEB_ORIGIN' | 'SCANS_BUCKET' | 'FIGURES_BUCKET' | 'COPIE_STATE_MACHINE_ARN' | 'EXO_GEN_FUNCTION' | 'SHARE_PUBLIC_ENABLED' | 'BUGREPORT_ENABLED' | 'BUGREPORT_TOPIC_ARN' | 'VALIDATED_GEN_FUNCTION' | 'VALIDATION_ENABLED')[];
  /** Memoire (Mo) et delai (s) si differents du defaut (256 Mo, 10 s; 30 s pour le role admin). */
  memoryMb?: number;
  timeoutS?: number;
}

/**
 * Handlers du lot L3 et role de chacun (moindre privilege). Un role par profil d'acces, jamais de `*` sur les ressources.
 * Les noms de roles ne sont PAS ceux de `processingRoleNames` (aucun droit Bedrock ici).
 */
export const GAME_HANDLERS: ReadonlyArray<HandlerDef> = [
  { name: 'me-get', role: 'read' },
  { name: 'family-read', role: 'read' },
  // contract-v1.4 (H1-A): historique des tests de l'eleve. Role dedie `readDocs`: lit aussi les questions (DOC#*), GetItem seul; aucun droit d'ecriture ni de suppression.
  { name: 'tests-read', role: 'readDocs' },
  // contract-v1.4 (H1-B): vue parent (lecture seule; role dedie, sans DOC#) et archive d'export (lecture de la famille, ecriture S3 sous exports/ seulement).
  { name: 'family-progress', role: 'progress' },
  // 29 s: sous la limite de 30 s d'API Gateway. 1 Go: l'archive se construit en memoire (design H1 section 6, 50 000 passages au plus).
  { name: 'family-export-archive', role: 'archive', needs: ['SCANS_BUCKET'], memoryMb: 1024, timeoutS: 29 },
  { name: 'session-get', role: 'play' },
  { name: 'answers-post', role: 'play' },
  // contract-v1.7 (Q1): tirage sur plusieurs fiches ou un dossier. shortcut: role `play` (ecriture STUDENT#* large, comme session-get); role dedie PROFILE seul a voir.
  { name: 'practice-post', role: 'play' },
  { name: 'docs-mark-read', role: 'play' },
  { name: 'reports-validate', role: 'play' },
  { name: 'students-create', role: 'account', needs: ['USER_POOL_ID', 'WEB_ORIGIN'] },
  { name: 'family-create', role: 'account', needs: ['USER_POOL_ID'] },
  { name: 'students-link', role: 'manage', needs: ['USER_POOL_ID', 'WEB_ORIGIN'] },
  { name: 'students-update', role: 'manage', needs: ['USER_POOL_ID'] },
  // contract-v1.8 (ID1): nouvel identifiant de connexion. Role DEDIE: ni `account` ni `manage` (l'un ecrit les attributs, l'autre deconnecte).
  { name: 'students-login-id-post', role: 'loginId', needs: ['USER_POOL_ID'] },
  { name: 'students-delete', role: 'admin', needs: ['USER_POOL_ID', 'SCANS_BUCKET', 'FIGURES_BUCKET'] },
  { name: 'family-admin', role: 'admin', needs: ['USER_POOL_ID', 'SCANS_BUCKET', 'FIGURES_BUCKET'] },
  { name: 'activation-post', role: 'activation', needs: ['USER_POOL_ID', 'WEB_ORIGIN'] },
  // contract-v1.2 (A1): codes d'invitation parent par un administrateur (groupe Cognito `admin`)
  { name: 'admin-invitations', role: 'invite' },
  // contract-v1.9 (E1, docs/E1-design.md section 11): exercices et copies. Droits de chaque handler: shared/exo-access.ts (source unique, lue par infra/test/e1-access.test.ts).
  { name: 'exo-list', role: 'play' },
  { name: 'exo-get', role: 'play' },
  { name: 'exo-post', role: 'play', needs: ['EXO_GEN_FUNCTION'] }, // lance `exo-gen` en asynchrone (lambda:InvokeFunction sur cette seule fonction)
  { name: 'exo-hint-post', role: 'play' },
  { name: 'exo-solution-post', role: 'play' },
  { name: 'copie-get', role: 'play' }, // credit a la premiere lecture d'une copie corrigee (ecrit PROFILE, TEST#...); ne lit jamais S3
  // Role dedie sans Bedrock: signe l'envoi des pages, controle qu'elles sont la, demarre la machine `copie`. Jamais GetObject.
  { name: 'copies-create', role: 'copieStart', needs: ['SCANS_BUCKET'] },
  { name: 'copies-submit', role: 'copieStart', needs: ['SCANS_BUCKET', 'COPIE_STATE_MACHINE_ARN'] },
  // Ecart au design (qui le mettait dans `play`): `play` n'a pas DeleteItem, par choix. Role dedie: DeleteItem STUDENT# et DeleteObject copies/*.
  { name: 'copie-delete', role: 'copieDelete', needs: ['SCANS_BUCKET'] },
  // contract-v1.12 (S1-A, #34): partage de QCM par lien, huit fonctions pour neuf routes. Roles: shared/share-access.ts (SHARE_HANDLERS, source unique). Ferme par defaut (SHARE_PUBLIC_ENABLED).
  { name: 'shares-shareable', role: 'shareRead', needs: ['SHARE_PUBLIC_ENABLED'] },
  { name: 'shares-create', role: 'shareMake', needs: ['SHARE_PUBLIC_ENABLED'] },
  { name: 'shares-list', role: 'shareView', needs: ['SHARE_PUBLIC_ENABLED'] },
  { name: 'shares-delete', role: 'shareManage', needs: ['SHARE_PUBLIC_ENABLED'] },
  { name: 'shares-parent-list', role: 'shareView', needs: ['SHARE_PUBLIC_ENABLED'] },
  { name: 'shares-parent-delete', role: 'shareManage', needs: ['SHARE_PUBLIC_ENABLED'] },
  { name: 'shares-open', role: 'sharePublic', needs: ['SHARE_PUBLIC_ENABLED'] },
  { name: 'shares-report', role: 'sharePublic', needs: ['SHARE_PUBLIC_ENABLED'] },
  // contract-v1.13 (support): « Signaler un probleme ». Ferme par defaut (BUGREPORT_ENABLED). Roles dedies, voir `bugReport` et `bugReportAdmin`.
  { name: 'bugreport-post', role: 'bugReport', needs: ['BUGREPORT_ENABLED', 'BUGREPORT_TOPIC_ARN'] },
  { name: 'bugreport-list', role: 'bugReportAdmin' },
  // contract-v1.15 (V1): valider le contenu non verifie. Role dedie `validate` (DeleteItem STUDENT# pour annuler, InvokeFunction sur `validated-gen`). Ferme par defaut (VALIDATION_ENABLED).
  { name: 'validation-put', role: 'validate', needs: ['VALIDATION_ENABLED', 'VALIDATED_GEN_FUNCTION'] },
  { name: 'validation-delete', role: 'validate', needs: ['VALIDATION_ENABLED'] },
  { name: 'validation-questions-post', role: 'validate', needs: ['VALIDATION_ENABLED', 'VALIDATED_GEN_FUNCTION'] },
];

export const gameRoleName = (env: Env, key: RoleKey) => `qcm-${env}-game-${key}-role`;

/**
 * Famille et jeu (L3, design-v2 10.2): comptes parent et eleve, activation, XP, series, badges, classement, anti-triche.
 * Fonctions `qcm-<env>-<handler>` reliees aux routes `owner: 'game'` de la stack Api. Les identifiants du pool Cognito, de l'API et du
 * bucket des scans sont lus dans SSM (publies par les stacks Auth, Api et Data): pas d'import entre stacks. Depend des stacks Auth et Api.
 */
export class GameStack extends Stack {
  constructor(scope: Construct, id: string, props: GameStackProps) {
    super(scope, id, props);
    const { envName } = props;
    for (const s of ['auth', 'api', 'data']) {
      const dep = scope.node.tryFindChild(stackName(envName, s));
      if (dep instanceof Stack) this.addStackDependency(dep);
    }

    const table = tableName(envName);
    const tableArn = this.formatArn({ service: 'dynamodb', resource: 'table', resourceName: table });
    const userPoolId = ssm.StringParameter.valueForStringParameter(this, ssmParam(envName, 'auth/userPoolId'));
    const apiId = ssm.StringParameter.valueForStringParameter(this, ssmParam(envName, 'api/id'));
    const scansBucket = ssm.StringParameter.valueForStringParameter(this, ssmParam(envName, 'data/scansBucket'));
    const figuresBucket = ssm.StringParameter.valueForStringParameter(this, ssmParam(envName, FIGURES_BUCKET_PARAM));
    const scansBucketArn = `arn:${this.partition}:s3:::${scansBucket}`;
    // E1: fonction de generation et machine `copie` (stack Exo), referencees par NOM: pas d'import entre stacks.
    const exoGenArn = this.formatArn({ service: 'lambda', resource: 'function', resourceName: fn(envName, EXO_FUNCTIONS.gen), arnFormat: ArnFormat.COLON_RESOURCE_NAME });
    const validatedGenArn = this.formatArn({ service: 'lambda', resource: 'function', resourceName: fn(envName, EXO_FUNCTIONS.validated), arnFormat: ArnFormat.COLON_RESOURCE_NAME });
    const copieMachineArn = this.formatArn({ service: 'states', resource: 'stateMachine', resourceName: copieStateMachineName(envName), arnFormat: ArnFormat.COLON_RESOURCE_NAME });
    // Sujet d'alerte de la stack Budget, reference par NOM (pas d'import entre stacks).
    const alertTopicArn = this.formatArn({ service: 'sns', resource: alertTopicName(envName), arnFormat: ArnFormat.NO_RESOURCE_NAME });
    const poolArn = this.formatArn({ service: 'cognito-idp', resource: 'userpool', resourceName: userPoolId });
    const webOrigin = webOriginFor(this, envName);

    // DynamoDB: chaque instruction est limitee aux partitions que le role utilise (dynamodb:LeadingKeys), comme verify-stack.
    // shortcut: IAM filtre la cle de partition, pas la cle de tri: `play` pourrait ecrire n'importe quel element STUDENT#/FAMILY#
    // (par exemple FAMILY#<fid>/META); « chaque type a un seul ecrivain » repose sur le code et ses tests pour ces partitions.
    const ddb = (actions: string[], leading: string[], index = false) =>
      new iam.PolicyStatement({
        actions: actions.map((a) => `dynamodb:${a}`),
        resources: index ? [tableArn, `${tableArn}/index/GSI1`] : [tableArn],
        conditions: { 'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': leading } },
      });
    // Risque accepte: IAM ne filtre pas les utilisateurs Cognito par groupe. Les actions ci-dessous valent pour TOUT le pool; en particulier
    // `AdminSetUserPassword` (role `activation`, route publique) permettrait de changer le mot de passe d'un parent si le code etait contourne.
    // Mitigation: le jeton d'activation (256 bits, usage unique, 24 h) et le nom d'utilisateur lu en base, jamais dans la requete.
    const cognito = (actions: string[]) => new iam.PolicyStatement({ actions: actions.map((a) => `cognito-idp:${a}`), resources: [poolArn] });
    const READ = ['GetItem', 'Query'];
    // TransactWriteItems exige les droits de chaque action de la transaction (ici Put pour nos elements, Update pour les quotas).
    const WRITE = ['PutItem', 'UpdateItem', 'ConditionCheckItem'];
    const FAM = ['FAMILY#*'];
    const STU = ['STUDENT#*'];

    const policies: Record<RoleKey, iam.PolicyStatement[]> = {
      // Lectures seules (profil, tableau de bord, classement).
      read: [ddb(READ, [...FAM, ...STU])],
      // Historique des tests (H1-A): profil, eleve, passages (STUDENT#, FAMILY#) et questions des fiches (DOC#). Lecture seule; GetItem et Query seulement.
      // Role distinct de `read`: DOC#* n'est pas donne a me-get ni a family-read.
      readDocs: [ddb(READ, [...FAM, ...STU]), ddb(['GetItem'], ['DOC#*'])], // DOC#: GetItem seul (pas de Query)
      // Vue parent (H1-B): profil, eleve, passages, fiches et scans de l'eleve (tout sous STUDENT#), famille (FAMILY#). Lecture seule; jamais DOC# (aucun texte de question).
      progress: [ddb(READ, [...FAM, ...STU])],
      // Archive d'export (H1-B): lit comme l'export JSON (STUDENT#, FAMILY#, DOC# et l'index GSI1 des fiches de la famille); S3: ecrit, relit (pour signer) et liste
      // le seul prefixe exports/ (liste: compter les archives de l'heure). Aucune ecriture ni suppression DynamoDB, aucun droit sur scans/.
      archive: [
        ddb(READ, [...FAM, ...STU, 'DOC#*'], true),
        new iam.PolicyStatement({ actions: ['s3:PutObject', 's3:GetObject'], resources: [`arn:${this.partition}:s3:::${scansBucket}/exports/*`] }),
        new iam.PolicyStatement({ actions: ['s3:ListBucket'], resources: [`arn:${this.partition}:s3:::${scansBucket}`], conditions: { StringLike: { 's3:prefix': ['exports/*'] } } }),
      ],
      // Jeu: lit fiches/questions/verdicts (DOC#), ecrit PROFILE, DAY, ATT (STUDENT#), WEEK, quotas, bonus, signalements (FAMILY#).
      // E1: `exo-post` lance la generation (exo-gen) en asynchrone; ce droit est limite a cette fonction, appelee par son nom (pas d'import entre stacks).
      // Jamais DeleteItem (copie-delete a son propre role) ni S3.
      play: [ddb(READ, [...FAM, ...STU, 'DOC#*']), ddb(WRITE, [...FAM, ...STU]), new iam.PolicyStatement({ actions: ['lambda:InvokeFunction'], resources: [exoGenArn] })],
      // Creation: famille (groupe parent, famille_id) et eleve (utilisateur Cognito sans message), lien d'activation.
      account: [ddb([...READ, ...WRITE, 'DeleteItem'], [...FAM, 'ACTIVATION#*']), cognito(['AdminCreateUser', 'AdminAddUserToGroup', 'AdminUpdateUserAttributes', 'AdminGetUser', 'AdminDeleteUser'])],
      // Gestion: nouveau lien, suspension (desactive le compte et revoque ses jetons), quota.
      manage: [ddb([...READ, ...WRITE, 'DeleteItem'], [...FAM, 'ACTIVATION#*']), cognito(['AdminDisableUser', 'AdminEnableUser', 'AdminUserGlobalSignOut'])],
      // Suppression et export: efface tout, y compris l'utilisateur Cognito et les photos en cours.
      admin: [
        ddb([...READ, 'DeleteItem', 'BatchWriteItem'], [...FAM, ...STU, 'DOC#*', 'JOB#*', 'ACTIVATION#*'], true),
        // S1 (#34): supprimer un eleve ou la famille supprime d'abord les copies publiques de ses liens. Instruction SEPAREE, SHARE#* seulement (shared/share-access.ts).
        deleteSharesStatement(tableArn),
        cognito(['AdminDeleteUser']),
        new iam.PolicyStatement({ actions: ['s3:ListBucket'], resources: [`arn:${this.partition}:s3:::${scansBucket}`], conditions: { StringLike: { 's3:prefix': ['scans/*', 'exports/*', `${COPIES_PREFIX}*`] } } }),
        new iam.PolicyStatement({ actions: ['s3:DeleteObject'], resources: [`arn:${this.partition}:s3:::${scansBucket}/scans/*`, `arn:${this.partition}:s3:::${scansBucket}/exports/*`, `arn:${this.partition}:s3:::${scansBucket}/${COPIES_PREFIX}*`] }), // E1: copies/ (liste puis suppression, jamais de lecture)
        // R1-B: figures conservees de l'eleve ou de la famille supprimee (liste du prefixe figures/ puis suppression). Pas de lecture.
        new iam.PolicyStatement({ actions: ['s3:ListBucket'], resources: [`arn:${this.partition}:s3:::${figuresBucket}`], conditions: { StringLike: { 's3:prefix': ['figures/*'] } } }),
        new iam.PolicyStatement({ actions: ['s3:DeleteObject'], resources: [`arn:${this.partition}:s3:::${figuresBucket}/figures/*`] }),
      ],
      // Nouvel identifiant (ID1): lit l'eleve (GetItem), ecrit son nouvel identifiant (PutItem conditionnel a la version) dans la partition de la famille SEULEMENT.
      // Cognito: lit l'alias courant, pose le nouvel alias, revoque les jetons de rafraichissement. Rien d'autre (ni creation, ni suppression, ni mot de passe).
      loginId: [ddb(['GetItem', 'PutItem'], FAM), cognito(['AdminGetUser', 'AdminUpdateUserAttributes', 'AdminUserGlobalSignOut'])],
      // Route publique: lit l'eleve et le jeton (hache), consomme le jeton, pose le mot de passe. Rien d'autre.
      activation: [ddb([...READ, 'PutItem', 'DeleteItem'], ['ACTIVATION#*', ...FAM]), cognito(['AdminSetUserPassword'])],
      // Codes d'invitation: PutItem sur INVITE#* seulement (code et audit). Ni lecture, ni Cognito, ni autre partition (audit securite 2).
      invite: [ddb(['PutItem'], ['INVITE#*'])],
      // E1: DynamoDB et S3 DERIVES de shared/exo-access.ts (aucun GetObject); en plus, demarrer la machine `copie` et aucune autre.
      copieStart: [...e1Statements('copieStart', { env: envName, tableArn, bucketArn: scansBucketArn }), new iam.PolicyStatement({ actions: ['states:StartExecution'], resources: [copieMachineArn] })],
      // E1: lit l'eleve et la famille, supprime la copie (STUDENT#) et ses images par cles exactes. Ni liste, ni lecture S3.
      copieDelete: e1Statements('copieDelete', { env: envName, tableArn, bucketArn: scansBucketArn }),
      // S1 (#34): trois roles NOUVEAUX, DERIVES de shared/share-access.ts (source unique, test infra/test/s1-access.test.ts). Aucune fonction ne les utilise encore (lot S1-A):
      // `shareMake` (cree: seul a lire les cles de reponse), `shareManage` (liste, revoque, purge: jamais DOC#), `sharePublic` (route publique: SHARE#* seulement, ni Query ni autre partition).
      // `manage` reste INCHANGE (ni STUDENT#*, ni BatchWriteItem, ni SHARE#*): la coupure des liens passe par `shareManage`.
      shareMake: shareStatements('shareMake', tableArn),
      shareManage: shareStatements('shareManage', tableArn),
      sharePublic: shareStatements('sharePublic', tableArn),
      // S1-A (relecture #111 m5): lecture seule. `shareRead`: choix des questions (lit les cles de reponse, n'ecrit rien). `shareView`: listes de l'eleve et du parent (jamais DOC#, jamais d'ecriture).
      shareRead: shareStatements('shareRead', tableArn),
      shareView: shareStatements('shareView', tableArn),
      // Signalement (support): ECRITURE seule (aucun GetItem ni Query), trois partitions: le signalement, le compteur du jour du compte, la fenetre d'e-mail.
      // SNS: Publish sur le sujet d'alerte existant seulement. Aucun S3, aucun Cognito, aucune autre partition.
      bugReport: [ddb(['PutItem', 'UpdateItem'], ['BUGREPORT#*', 'BUGCOUNT#*', 'BUGMAIL#*']), new iam.PolicyStatement({ actions: ['sns:Publish'], resources: [alertTopicArn] })],
      // Liste admin: Query de BUGREPORT#* seulement (le groupe `admin` est verifie par le handler).
      bugReportAdmin: [ddb(['Query'], ['BUGREPORT#*'])],
      // V1: lit fiches, affirmations et questions (DOC#*, et la famille par GSI1 pour le parent), ecrit VALID#, VJOB#, VDAY# (STUDENT#), supprime VALID# (STUDENT# seulement),
      // lance `validated-gen` (cette fonction seulement). Aucun droit sur DOC# en ecriture, aucun Bedrock, aucun S3.
      validate: [ddb(READ, [...FAM, ...STU, 'DOC#*'], true), ddb(['PutItem', 'UpdateItem', 'ConditionCheckItem'], STU), ddb(['DeleteItem'], STU), new iam.PolicyStatement({ actions: ['lambda:InvokeFunction'], resources: [validatedGenArn] })],
    };

    const roles = {} as Record<RoleKey, iam.Role>;
    for (const key of Object.keys(policies) as RoleKey[]) {
      roles[key] = new iam.Role(this, `Role-${key}`, {
        roleName: gameRoleName(envName, key),
        assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
      });
      for (const st of policies[key]) roles[key].addToPolicy(st);
    }

    const extra = { USER_POOL_ID: userPoolId, WEB_ORIGIN: webOrigin, SCANS_BUCKET: scansBucket, FIGURES_BUCKET: figuresBucket, COPIE_STATE_MACHINE_ARN: copieMachineArn, EXO_GEN_FUNCTION: fn(envName, EXO_FUNCTIONS.gen), VALIDATED_GEN_FUNCTION: fn(envName, EXO_FUNCTIONS.validated),
      // V1: FERME par defaut en dev et en prod, y compris pour le site. Ouvrir = `cdk deploy -c validationEnabled=true` (PR dediee, avec la hausse de POLICY_VERSION).
      VALIDATION_ENABLED: this.node.tryGetContext('validationEnabled') === 'true' ? 'true' : 'false',
      // S1: FERME par defaut en dev et en prod. Ouvrir = `cdk deploy -c sharePublicEnabled=true` (deploiement actif, a decider par le proprietaire apres la validation des couts et des textes legaux).
      SHARE_PUBLIC_ENABLED: this.node.tryGetContext('sharePublicEnabled') === 'true' ? 'true' : 'false',
      // Support: FERME par defaut. Ouvrir = `cdk deploy -c bugReportEnabled=true`, ensemble avec VITE_BUGREPORT_ENABLED et la nouvelle version de la politique.
      BUGREPORT_ENABLED: this.node.tryGetContext('bugReportEnabled') === 'true' ? 'true' : 'false', BUGREPORT_TOPIC_ARN: alertTopicArn };
    for (const h of GAME_HANDLERS) {
      const logGroup = new logs.LogGroup(this, `Logs-${h.name}`, { retention: logs.RetentionDays.TWO_WEEKS, removalPolicy: RemovalPolicy.DESTROY });
      logGroup.grantWrite(roles[h.role]); // journaux de CETTE fonction seulement
      const f = new NodejsFunction(this, `Fn-${h.name}`, {
        functionName: fn(envName, h.name),
        entry: fileURLToPath(new URL(`../../api/src/handlers/${h.name}.ts`, import.meta.url)),
        handler: 'handler',
        runtime: lambda.Runtime.NODEJS_22_X,
        architecture: lambda.Architecture.ARM_64,
        memorySize: h.memoryMb ?? 256,
        timeout: Duration.seconds(h.timeoutS ?? (h.role === 'admin' ? 30 : 10)),
        role: roles[h.role],
        environment: { TABLE_NAME: table, QCM_ENV: envName, ...Object.fromEntries((h.needs ?? []).map((n) => [n, extra[n]])) },
        logGroup,
        bundling: { minify: true, sourceMap: false, target: 'node22' },
      });
      // Invocation par l'API de cet environnement seulement (identifiant lu dans SSM), jamais par un autre principal.
      f.addPermission('InvokeFromApi', {
        principal: new iam.ServicePrincipal('apigateway.amazonaws.com'),
        sourceArn: this.formatArn({ service: 'execute-api', resource: apiId, resourceName: '*/*' }),
      });
    }
  }
}
