import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ApiError } from './api';
import { APP, BY_CODE, EXTRA, NET, NET_UPLOAD } from './errors';

// docs/errors.md est le reflet du catalogue. Pour le regenerer: UPDATE_ERRORS_DOC=1 npx vitest run src/errors-doc.test.ts
describe('docs/errors.md', () => {
  it('suit le catalogue', () => {
    const path = resolve(process.cwd(), '..', 'docs', 'errors.md');
    const text = (m: string | ((e: ApiError) => string), k: string) => (typeof m === 'function' ? m(new ApiError(409, k, 'x', '2027-01-01')) : m);
    const rows = [
      ...Object.entries(EXTRA).map(([k, v]) => [v.code, k, text(v.message, k), v.actions.join(', ')]),
      ...Object.entries(BY_CODE).map(([k, v]) => [v.code, k, text(v.message, k), v.actions.join(', ')]),
      [NET.code, '(reseau)', text(NET.message, ''), NET.actions.join(', ')],
      [NET_UPLOAD.code, '(envoi de photo)', text(NET_UPLOAD.message, ''), NET_UPLOAD.actions.join(', ')],
      [APP.code, '(ecran plante)', text(APP.message, ''), APP.actions.join(', ')],
    ].sort((a, b) => a[0].localeCompare(b[0]));
    const body = rows.map((r) => `| ${r.join(' | ')} |`).join('\n');
    const md = `# Catalogue des erreurs\n\nGenere par \`web/src/errors-doc.test.ts\`. Le code est stable; le message peut etre reformule. Les textes ecrits expres par un ecran (QCM-APP-03) ou par un parcours d'inscription (QCM-CON-04) sont montres tels quels.\n\n| Code | Source | Message | Actions |\n|---|---|---|---|\n${body}\n`;
    if (process.env.UPDATE_ERRORS_DOC) writeFileSync(path, md);
    expect(readFileSync(path, 'utf8')).toBe(md);
  });
});
