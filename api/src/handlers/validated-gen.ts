// Lambda `validated-gen` (V1, role `exo-role`, Haiku seulement): invoquee en asynchrone par validation-questions-post. Aucun contenu n'est journalise.
import { log } from '../../../shared/log/index.js';
import { processingDeps } from '../exo/runtime.js';
import { generateValidated } from '../validate/gen.js';
import type { GenInput } from '../validate/service.js';

export const handler = async (input: GenInput): Promise<void> => {
  const t0 = Date.now();
  const r = await generateValidated(await processingDeps(), { sid: String(input.sid), fid: String(input.fid), docId: String(input.docId) }, process.env.VALIDATION_ENABLED === 'true');
  log({ step: 'validated-gen', status: r === 'prete' ? 'ok' : 'rejected', durationMs: Date.now() - t0 });
};
