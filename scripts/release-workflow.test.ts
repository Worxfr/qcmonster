// Garde-fous du workflow `release` (docs/ops/release.md): tag et release GitHub, sans acces cloud ni push.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = new URL('..', import.meta.url).pathname;
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const strip = (t: string) => t.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
const code = strip(read('.github/workflows/release.yml'));

describe('workflow release', () => {
  it('lancement manuel seulement, sans entree, depuis main', () => {
    expect(code).toMatch(/^on:\s*\n\s+workflow_dispatch:\s*$/m);
    expect(code).not.toMatch(/\binputs:/);
    const triggers = code.split('permissions:')[0]; // le bloc `on:`
    expect(triggers).not.toMatch(/^[ \t]*(push|pull_request|schedule|workflow_run|release):/m);
    expect(code).toContain("github.ref == 'refs/heads/main'");
  });
  it('contents: write au niveau du job seulement; ni OIDC, ni cloud, ni environnement; aucun push', () => {
    expect(code).toMatch(/^permissions: \{\}$/m);
    expect(code.match(/contents: write/g)).toHaveLength(1);
    expect(code.split('jobs:')[0]).not.toMatch(/contents: write/);
    expect(code).not.toMatch(/id-token|aws-actions|configure-aws|environment:/);
    expect(code).not.toMatch(/git push|git tag|git commit|--force/);
    expect(code).toContain('persist-credentials: false');
  });
  it('aucune expression ${{ }} dans un script `run:` (les valeurs passent par env)', () => {
    let inRun = false;
    let indent = 0;
    const bad: string[] = [];
    for (const l of code.split('\n')) {
      const m = /^(\s*)(?:-\s+)?run:(.*)$/.exec(l);
      if (m) {
        inRun = true;
        indent = m[1].length;
        if (m[2].includes('${{')) bad.push(l.trim());
      } else if (inRun) {
        if (l.trim() && l.length - l.trimStart().length <= indent) inRun = false;
        else if (l.includes('${{')) bad.push(l.trim());
      }
    }
    expect(bad).toEqual([]);
  });
  it('deploy.yml n\'a pas gagne contents: write', () => {
    expect(read('.github/workflows/deploy.yml')).not.toMatch(/contents: write/);
  });
});
