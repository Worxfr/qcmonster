// Assemblage reel des Lambda « Signaler un probleme ». Lu a la premiere invocation. DynamoDB: PutItem/UpdateItem (ecriture) ou Query du jour (admin); SNS: Publish sur le sujet d'alerte existant.
import { randomBytes } from 'node:crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import { ENVS, type Env } from '../../../shared/names.js';
import type { BugDb, BugDeps } from '../support/bugreport.js';

const need = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} manquant`);
  return v;
};
const conditional = (e: unknown) => (e as { name?: string }).name === 'ConditionalCheckFailedException';

let doc: DynamoDBDocumentClient | undefined;
const client = () => (doc ??= DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } }));

export function bugDb(table: string): BugDb {
  const c = client();
  return {
    async put(item) {
      await c.send(new PutCommand({ TableName: table, Item: item }));
    },
    async bump(key, max, ttl) {
      try {
        await c.send(new UpdateCommand({ TableName: table, Key: key, UpdateExpression: 'ADD #n :one SET #ttl = :ttl', ConditionExpression: 'attribute_not_exists(#n) OR #n < :max', ExpressionAttributeNames: { '#n': 'n', '#ttl': 'ttl' }, ExpressionAttributeValues: { ':one': 1, ':max': max, ':ttl': ttl } }));
        return true;
      } catch (e) {
        if (conditional(e)) return false;
        throw e;
      }
    },
    async mailSlot(key, nowS, windowS) {
      try {
        const r = await c.send(new UpdateCommand({ TableName: table, Key: key, UpdateExpression: 'SET #at = :now, pending = :zero', ConditionExpression: 'attribute_not_exists(#at) OR #at < :cut', ExpressionAttributeNames: { '#at': 'at' }, ExpressionAttributeValues: { ':now': nowS, ':zero': 0, ':cut': nowS - windowS }, ReturnValues: 'ALL_OLD' }));
        return { send: true, missed: Number(r.Attributes?.pending ?? 0) };
      } catch (e) {
        if (!conditional(e)) throw e;
        await c.send(new UpdateCommand({ TableName: table, Key: key, UpdateExpression: 'ADD pending :one', ExpressionAttributeValues: { ':one': 1 } }));
        return { send: false, missed: 0 };
      }
    },
    async queryDay(day, limit) {
      const r = await c.send(new QueryCommand({ TableName: table, KeyConditionExpression: 'PK = :pk', ExpressionAttributeValues: { ':pk': `BUGREPORT#${day}` }, Limit: limit }));
      return (r.Items ?? []) as Record<string, unknown>[];
    },
  };
}

const REF_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export const newRef = (bytes: Uint8Array = randomBytes(6)): string => Array.from(bytes, (b) => REF_ALPHABET[b % REF_ALPHABET.length]).join('');

/** `BUGREPORT_ENABLED` vaut `true` pour ouvrir; toute autre valeur (ou absente) = ferme. */
export function bugDeps(): BugDeps {
  const env = need('QCM_ENV') as Env;
  if (!ENVS.includes(env)) throw new Error('QCM_ENV invalide');
  const topic = process.env.BUGREPORT_TOPIC_ARN;
  return {
    db: bugDb(need('TABLE_NAME')),
    env,
    now: () => new Date(),
    newRef: () => newRef(),
    notify: async (subject, message) => {
      if (topic) await new SNSClient({}).send(new PublishCommand({ TopicArn: topic, Subject: subject, Message: message }));
    },
    enabled: process.env.BUGREPORT_ENABLED === 'true',
  };
}
