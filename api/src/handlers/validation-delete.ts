// Handler Lambda `validation-delete` (V1): DELETE /docs/{docId}/claims/validation. Annule des validations; eleve proprietaire ou parent.
import { z } from 'zod';
import { authOf, json, parseBody, pathId, wrap } from '../lib/http.js';
import { callerOf, deleteValidation, parseTarget } from '../validate/service.js';
import { validateDeps } from './runtime.js';

export const handler = wrap('validation-delete', async (e) => json(200, await deleteValidation(validateDeps(), callerOf(authOf(e)), pathId(e, 'docId'), parseTarget(parseBody(e, z.unknown())))));
