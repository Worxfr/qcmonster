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

// Logique des gardes (scripts/release-guard.sh), executee pour de vrai avec un faux `gh` (qui applique le vrai filtre jq a des reponses fixes) et un faux `git`.
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const GUARD = join(ROOT, 'scripts/release-guard.sh');
const SHA = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);

function sandbox(opts: { notes?: string; releaseExists?: boolean; remoteTag?: boolean; runs?: { id: number; head_sha: string }[]; jobs?: Record<number, { name: string; conclusion: string }[]> } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'qcm-release-'));
  const bin = join(dir, 'bin');
  execFileSync('mkdir', ['-p', bin]);
  writeFileSync(join(dir, 'notes.json'), opts.notes ?? JSON.stringify({ releases: [{ version: '0.2.0' }] }));
  writeFileSync(join(dir, 'runs.json'), JSON.stringify({ workflow_runs: opts.runs ?? [] }));
  for (const [id, jobs] of Object.entries(opts.jobs ?? {})) writeFileSync(join(dir, `jobs-${id}.json`), JSON.stringify({ jobs }));
  const script = (name: string, body: string) => { writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`); chmodSync(join(bin, name), 0o755); };
  script('gh', `
if [ "$1" = release ] && [ "$2" = view ]; then exit ${opts.releaseExists ? 0 : 1}; fi
if [ "$1" = api ]; then
  path="$2"; shift 2; jq_expr=""
  while [ $# -gt 0 ]; do if [ "$1" = --jq ]; then jq_expr="$2"; shift; fi; shift; done
  case "$path" in
    */workflows/deploy.yml/runs*) f="${dir}/runs.json" ;;
    */actions/runs/*/jobs) id=\${path#*/actions/runs/}; id=\${id%/jobs}; f="${dir}/jobs-$id.json"; [ -f "$f" ] || f="${dir}/runs.json" ;;
    *) exit 3 ;;
  esac
  jq -r "$jq_expr" "$f"
  exit 0
fi
exit 4`);
  script('git', `if [ "$1" = ls-remote ]; then exit ${opts.remoteTag ? 0 : 2}; fi; exit 0`);
  return { dir, env: { PATH: `${bin}:${process.env.PATH}`, REPO: 'Worxfr/qcmonster', TAG: 'v0.2.0', SHA, NOTES_FILE: join(dir, 'notes.json'), HOME: dir } };
}
function run(sub: string, sb: ReturnType<typeof sandbox>, extra: Record<string, string> = {}) {
  try {
    const out = execFileSync('bash', [GUARD, sub], { env: { ...sb.env, ...extra }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { code: 0, out };
  } catch (e) {
    const err = e as { status: number; stderr: string };
    return { code: err.status, out: err.stderr };
  }
}

describe('release-guard.sh: version', () => {
  const v = (version: unknown) => run('version', sandbox({ notes: JSON.stringify({ releases: [{ version }] }) }));
  it('semver strict accepte', () => {
    expect(v('0.2.0')).toEqual({ code: 0, out: 'tag=v0.2.0\n' });
    expect(v('10.20.30').out).toBe('tag=v10.20.30\n');
  });
  it('refuse tout le reste: prefixe, suffixe, zero en tete, partielle, plusieurs lignes, absente', () => {
    for (const bad of ['v0.2.0', '0.2.0-beta', '0.2.0; x', '01.2.3', '0.2', '1.2.3\n9.9.9', '', ' 0.2.0', null]) expect(v(bad).code, JSON.stringify(bad)).toBe(1);
  });
  it('refuse un fichier sans version', () => {
    expect(run('version', sandbox({ notes: '{"releases":[]}' })).code).toBe(1);
  });
});

describe('release-guard.sh: tag-free', () => {
  it('passe si ni release ni tag distant', () => expect(run('tag-free', sandbox()).code).toBe(0));
  it('refuse si la release existe', () => expect(run('tag-free', sandbox({ releaseExists: true })).code).toBe(1));
  it('refuse si seul le tag distant existe', () => expect(run('tag-free', sandbox({ remoteTag: true })).code).toBe(1));
});

describe('release-guard.sh: prod-deployed', () => {
  const ok = [{ name: 'checks', conclusion: 'success' }, { name: 'deploy-prod', conclusion: 'success' }];
  it('passe: run reussi pour ce SHA avec deploy-prod reussi', () => {
    const r = run('prod-deployed', sandbox({ runs: [{ id: 7, head_sha: SHA }], jobs: { 7: ok } }));
    expect(r.code).toBe(0);
    expect(r.out).toContain('run 7');
  });
  it('refuse sans aucun run', () => expect(run('prod-deployed', sandbox()).code).toBe(1));
  it('refuse si le run reussi est pour un autre commit', () => {
    expect(run('prod-deployed', sandbox({ runs: [{ id: 7, head_sha: OTHER }], jobs: { 7: ok } })).code).toBe(1);
  });
  it('refuse si deploy-prod est saute, en echec ou absent (deploiement dev)', () => {
    for (const jobs of [[{ name: 'deploy-prod', conclusion: 'skipped' }], [{ name: 'deploy-prod', conclusion: 'failure' }], [{ name: 'deploy-dev', conclusion: 'success' }], []]) {
      expect(run('prod-deployed', sandbox({ runs: [{ id: 7, head_sha: SHA }], jobs: { 7: jobs } })).code).toBe(1);
    }
  });
  it('cherche dans tous les runs du SHA, pas seulement le premier', () => {
    const sb = sandbox({ runs: [{ id: 5, head_sha: SHA }, { id: 7, head_sha: SHA }], jobs: { 5: [{ name: 'deploy-prod', conclusion: 'skipped' }], 7: ok } });
    expect(run('prod-deployed', sb).out).toContain('run 7');
  });
  it('refuse un SHA qui n\'est pas hexadecimal (il entre dans un filtre jq)', () => {
    const sb = sandbox({ runs: [{ id: 7, head_sha: SHA }], jobs: { 7: ok } }); // sans la garde, le filtre `or true` retiendrait ce run
    expect(run('prod-deployed', sb, { SHA: 'x" or true or "' }).code).toBe(1);
  });
});

describe('release.yml appelle les gardes', () => {
  it('chaque garde est une etape du job, avant la creation de la release', () => {
    const at = (s: string) => code.indexOf(s);
    expect(at('release-guard.sh version')).toBeGreaterThan(0);
    expect(at('release-guard.sh tag-free')).toBeGreaterThan(at('release-guard.sh version'));
    expect(at('release-guard.sh prod-deployed')).toBeGreaterThan(at('release-guard.sh tag-free'));
    expect(at('gh release create')).toBeGreaterThan(at('release-guard.sh prod-deployed'));
  });
});
