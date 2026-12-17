// Handler Lambda `validation-put` (V1): PUT /docs/{docId}/claims/validation. Eleve proprietaire ou parent de la famille; identite tiree du jeton.
import { validatedInvoker } from '../validate/aws.js';
import { authOf, json, pathId, wrap } from '../lib/http.js';
import { callerOf, parseTarget, putValidation } from '../validate/service.js';
import { parseBody } from '../lib/http.js';
import { validateDeps } from './runtime.js';
import { z } from 'zod';

export const handler = wrap('validation-put', async (e) => json(200, await putValidation(validateDeps(), callerOf(authOf(e)), pathId(e, 'docId'), parseTarget(parseBody(e, z.unknown())), validatedInvoker())));
