// Handler Lambda `bugreport-post`: POST /me/bug-reports (eleve ou parent). Corps en liste fermee; le role vient du jeton. Le commentaire n'est jamais journalise.
import { authOf, json, parseBody, wrap } from '../lib/http.js';
import { BugReportRequestSchema } from '../../../shared/contract/generated/schemas.js';
import { createBugReport, parseBug } from '../support/bugreport.js';
import { bugDeps } from './bugreport-runtime.js';

export const handler = wrap('bugreport-post', async (e) => {
  const auth = authOf(e);
  const raw = parseBody(e, BugReportRequestSchema.passthrough()); // 4 Ko au plus, JSON valide; la liste fermee est imposee par parseBug
  return json(201, await createBugReport(bugDeps(), auth, parseBug(raw)));
});
