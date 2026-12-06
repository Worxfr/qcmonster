import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { describe, expect, it } from 'vitest';
import { dynamoDb, memoryDb } from './ports.js';

/** Faux client DynamoDB: garde la derniere commande et renvoie une reponse fixee. */
function fake(response: unknown, error?: { name: string }) {
  const sent: { input: Record<string, unknown> }[] = [];
  const client = {
    send: async (c: { input: Record<string, unknown> }) => {
      sent.push(c);
      if (error) throw Object.assign(new Error('x'), error);
      return response;
    },
  } as unknown as DynamoDBDocumentClient;
  return { db: dynamoDb(client, 'qcm-test', async () => {}), sent };
}

describe('adaptateur DynamoDB', () => {
  it("construit l'expression de mise a jour avec conditions et ensembles, et renvoie des tableaux", async () => {
    const { db, sent } = fake({ Attributes: { PK: 'a', SK: 'b', uploadedKeys: new Set(['k1', 'k2']) } });
    const r = await db.update({ PK: 'a', SK: 'b' }, { set: { state: 'x' }, add: { n: 1 }, addSet: { uploadedKeys: ['k1'] }, remove: ['old'], cond: { exists: true, in: { state: ['p', 'q'] }, lt: { n: 10 } } });
    expect(r?.uploadedKeys).toEqual(['k1', 'k2']);
    const i = sent[0].input;
    expect(i.UpdateExpression).toMatch(/^SET #state = :v0 ADD #n :v1, #uploadedKeys :v2 REMOVE #old$/);
    expect(i.ConditionExpression).toBe('attribute_exists(PK) AND #state IN (:v3, :v4) AND (attribute_not_exists(#n) OR #n < :v5)');
    expect(i.ReturnValues).toBe('ALL_NEW');
  });
  it('condition non remplie: undefined, autre erreur: remontee', async () => {
    expect(await fake(undefined, { name: 'ConditionalCheckFailedException' }).db.update({ PK: 'a', SK: 'b' }, { set: { a: 1 } })).toBeUndefined();
    await expect(fake(undefined, { name: 'ProvisionedThroughputExceededException' }).db.update({ PK: 'a', SK: 'b' }, { set: { a: 1 } })).rejects.toThrow();
  });
  it('put conditionnel: false si existe deja', async () => {
    expect(await fake(undefined, { name: 'ConditionalCheckFailedException' }).db.put({ PK: 'a', SK: 'b' }, true)).toBe(false);
  });
  it('transaction: seul ConditionalCheckFailed donne false; ValidationError (type incompatible) et annulation sans raison remontent', async () => {
    const ops = [{ key: { PK: 'a', SK: 'b' }, spec: { set: { x: 1 } } }];
    const cancel = (CancellationReasons?: { Code: string }[]) => fake(undefined, { name: 'TransactionCanceledException', ...(CancellationReasons ? { CancellationReasons } : {}) } as { name: string }).db.transact(ops);
    expect(await cancel([{ Code: 'None' }, { Code: 'ConditionalCheckFailed' }])).toBe(false);
    expect(await cancel([{ Code: 'None' }, { Code: 'TransactionConflict' }])).toBe(false); // concurrence legitime: 409 chez les appelants
    expect(await cancel([{ Code: 'ConditionalCheckFailed' }, { Code: 'TransactionConflict' }])).toBe(false);
    await expect(cancel([{ Code: 'None' }, { Code: 'None' }])).rejects.toThrow(); // aucune raison d'echec: pas un refus
    await expect(cancel([{ Code: 'TransactionConflict' }, { Code: 'ValidationError' }])).rejects.toThrow();
    await expect(cancel([{ Code: 'ProvisionedThroughputExceeded' }])).rejects.toThrow();
    await expect(cancel([{ Code: 'ItemCollectionSizeLimitExceeded' }])).rejects.toThrow();
    await expect(cancel([{ Code: 'None' }, { Code: 'ValidationError' }])).rejects.toThrow();
    await expect(cancel([{ Code: 'ConditionalCheckFailed' }, { Code: 'ValidationError' }])).rejects.toThrow();
    await expect(cancel([{ Code: 'ThrottlingError' }])).rejects.toThrow();
    await expect(cancel()).rejects.toThrow();
  });
  it('appendList: SET a = list_append(if_not_exists(a, init), add), sans ADD', async () => {
    const { db, sent } = fake({ Attributes: { PK: 'a', SK: 'b', l: ['x', 'y'] } });
    await db.update({ PK: 'a', SK: 'b' }, { appendList: { l: { init: ['x'], add: ['y'] } } });
    expect(sent[0].input.UpdateExpression).toBe('SET #l = list_append(if_not_exists(#l, :v0), :v1)');
    expect(sent[0].input.ExpressionAttributeValues).toEqual({ ':v0': ['x'], ':v1': ['y'] });
  });
});

describe('memoryDb: semantique de types DynamoDB', () => {
  it('ADD d ensemble sur une LISTE: refuse (update: ValidationException, transaction: ValidationError); sur un ensemble ou un attribut absent: accepte', async () => {
    const db = memoryDb();
    const k = { PK: 'a', SK: 'b' };
    await db.put({ ...k, liste: ['x'] });
    await expect(db.update(k, { addSet: { liste: ['y'] } })).rejects.toMatchObject({ name: 'ValidationException' });
    await expect(db.transact([{ key: k, spec: { addSet: { liste: ['y'] } } }])).rejects.toMatchObject({ name: 'TransactionCanceledException', CancellationReasons: [{ Code: 'ValidationError' }] });
    await expect(db.transact([{ key: k, spec: { addSet: { liste: ['y'] }, cond: { absent: ['liste'] } } }])).rejects.toMatchObject({ CancellationReasons: [{ Code: 'ValidationError' }] }); // type avant condition
    await expect(db.update(k, { addSet: { liste: ['y'] }, cond: { absent: ['liste'] } })).rejects.toMatchObject({ name: 'ValidationException' });
    expect((await db.get(k))!.liste).toEqual(['x']); // rien ecrit
    await db.update(k, { addSet: { ens: ['p'] } });
    await db.update(k, { addSet: { ens: ['p', 'q'] } });
    expect((await db.get(k))!.ens).toEqual(['p', 'q']);
    await expect(db.update(k, { appendList: { ens: { init: [], add: ['z'] } } })).rejects.toMatchObject({ name: 'ValidationException' });
  });
});
