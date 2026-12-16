// Handler Lambda `bugreport-list`: GET /admin/bug-reports?day=aaaa-mm-jj. Groupe `admin` verifie avant tout appel AWS.
import { json, requireAdmin, wrap } from '../lib/http.js';
import { listBugReports } from '../support/bugreport.js';
import { bugDeps } from './bugreport-runtime.js';

export const handler = wrap('bugreport-list', async (e) => {
  requireAdmin(e);
  return json(200, await listBugReports(bugDeps(), e.queryStringParameters?.day));
});
