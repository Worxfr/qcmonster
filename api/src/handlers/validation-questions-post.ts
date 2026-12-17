// Handler Lambda `validation-questions-post` (V1): POST /docs/{docId}/validated-questions. Lance `validated-gen` en asynchrone (202).
import { validatedInvoker } from '../validate/aws.js';
import { authOf, json, pathId, wrap } from '../lib/http.js';
import { callerOf, requestQuestions } from '../validate/service.js';
import { validateDeps } from './runtime.js';

export const handler = wrap('validation-questions-post', async (e) => json(202, await requestQuestions(validateDeps(), callerOf(authOf(e)), pathId(e, 'docId'), validatedInvoker())));
