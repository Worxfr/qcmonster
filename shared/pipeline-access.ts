// Acces DynamoDB des DEUX roles du pipeline de scan (#109): `pipeline-role` (toutes les etapes de la machine, dont `rev-extract` et `rev-generate`) et
// `pipeline-trigger-role` (`scan-start`). Avant #109 ils n'avaient pas de `dynamodb:LeadingKeys` et atteignaient toute la table, SHARE#* compris.
// SOURCE UNIQUE lue par trois choses:
//  - infra/lib/pipeline-stack.ts en derive les instructions IAM (une par verbe, LeadingKeys sur ces partitions);
//  - api/src/pipeline/pipeline-access.test.ts: chaque etape, exercee avec l'enregistreur d'acces (succes, echec a chaque stade, expiration, modification de cours), ne touche QUE ce qui est declare;
//  - infra/test/pipeline-roles.test.ts: le gabarit synthetise (dev et prod) accorde exactement cela, et rien sur SHARE#, INVITE#, ACTIVATION#, PASSAGE#, CLAIMCACHE#.
// Pas de DeleteItem: le port `remove` du pipeline est un BatchWriteItem (ports.ts). Pas de ConditionCheckItem: aucune transaction du pipeline n'utilise `check`.
// shortcut: IAM filtre la cle de partition, pas la cle de tri; le code et ses tests restent la garde des types d'elements. A resserrer si les partitions changent.
import type { ReviseAccess } from './revise-access.js';

export type PipelineRole = 'pipeline' | 'trigger';
export type PipelineAccess = Pick<ReviseAccess, 'get' | 'query' | 'put' | 'update' | 'batch'>;

export const PIPELINE_ACCESS: Record<PipelineRole, PipelineAccess> = {
  // PutItem inclut les transactions (marqueur QUOTAOP# sous FAMILY#, marqueur COSTADDED# sous JOB#); UpdateItem inclut les compteurs de quota (FAMILY#) et le compteur de cout (COST#<env>).
  pipeline: {
    get: ['STUDENT#', 'FAMILY#', 'JOB#', 'DOC#', 'COST#'],
    query: ['STUDENT#', 'FAMILY#', 'JOB#', 'DOC#'],
    put: ['STUDENT#', 'FAMILY#', 'JOB#', 'DOC#'],
    update: ['STUDENT#', 'FAMILY#', 'COST#'],
    batch: ['STUDENT#', 'JOB#', 'DOC#'],
  },
  // scan-start: lit le job, compte le fichier recu.
  trigger: { get: ['STUDENT#'], query: [], put: [], update: ['STUDENT#'], batch: [] },
};

// Partitions (cles de partition) fermees. SHAREREF#<k> et SHARESLOT#<k> sont des cles de TRI sous STUDENT# et FAMILY#: ils restent atteignables (IAM ne filtre pas la cle de tri), donc absents de cette liste.
export const PARTITIONS_FORBIDDEN = ['SHARE#', 'INVITE#', 'ACTIVATION#', 'PASSAGE#', 'CLAIMCACHE#'] as const satisfies readonly string[];
