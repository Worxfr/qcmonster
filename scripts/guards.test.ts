// Garde-fous du depot (design-v2 4.6 et 4.9): pas de modelId systeme, pas de console.*.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = new URL('..', import.meta.url).pathname;
const SKIP_DIRS = new Set(['node_modules', 'cdk.out', 'dist', 'generated', '.git']);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|js|mjs)$/.test(name) && !/\.test\.ts$/.test(name)) out.push(p);
  }
  return out;
}
const files = (dirs: string[]) => dirs.flatMap((d) => walk(join(ROOT, d))).filter(Boolean);
const rel = (p: string) => p.slice(ROOT.length);

describe('aucun modelId systeme', () => {
  const SYSTEM = /\b(?:eu|us|apac|global)\.anthropic\.|\banthropic\.claude/;
  const MODEL_ID = /modelId\s*[:=]\s*(['"`])([^'"`]*)\1/g;
  it('ni profil systeme eu.anthropic... dans le code (sauf la stack Models qui cree les profils d\'application)', () => {
    const bad = files(['api', 'shared', 'infra', 'mock', 'eval', 'e2e', 'web/src'])
      .filter((f) => !rel(f).endsWith('infra/lib/models-stack.ts'))
      .filter((f) => SYSTEM.test(readFileSync(f, 'utf8')));
    expect(bad.map(rel)).toEqual([]);
  });
  it('tout modelId litteral est un ARN de profil d\'application eu-west-3', () => {
    const bad: string[] = [];
    for (const f of files(['api', 'shared', 'infra', 'eval', 'e2e'])) {
      for (const m of readFileSync(f, 'utf8').matchAll(MODEL_ID)) {
        if (!m[2].startsWith('arn:aws:bedrock:eu-west-3:')) bad.push(`${rel(f)}: ${m[2]}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe('Bedrock: un seul client', () => {
  it('le SDK client-bedrock-runtime n\'est importe que par shared/bedrock.ts', () => {
    const bad = files(['api', 'shared', 'infra', 'eval', 'e2e', 'scripts'])
      .filter((f) => !rel(f).endsWith('shared/bedrock.ts'))
      .filter((f) => /client-bedrock-runtime/.test(readFileSync(f, 'utf8')));
    expect(bad.map(rel)).toEqual([]);
  });
});

describe('pas de console.*', () => {
  it('api, shared et infra utilisent log() (scripts/ et tests exclus)', () => {
    const bad = files(['api', 'shared', 'infra']).filter((f) => /\bconsole\s*\./.test(readFileSync(f, 'utf8')));
    expect(bad.map(rel)).toEqual([]);
  });
});

describe('aucun ID de compte AWS dans le depot', () => {
  // Regle du propriétaire: ni ID de compte, ni ARN complet, ni cle ou secret dans un fichier du depot (meme prive).
  // Le compte vient de secrets.AWS_ACCOUNT_ID (workflows), de CDK_DEFAULT_ACCOUNT (CDK) et de EXPECTED_ACCOUNT (setup-oidc.sh).
  const FAKE = new Set(['123456789012']); // fixtures de test clairement factices
  const TWELVE = /(?<!\d)\d{12}(?!\d)/g;
  it('aucune suite de 12 chiffres (hors fixtures factices) dans les fichiers suivis', () => {
    const list = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
    const bad: string[] = [];
    for (const f of list) {
      if (f === 'package-lock.json' || /\.(png|jpe?g|webp|ico|woff2?)$/.test(f)) continue;
      readFileSync(join(ROOT, f), 'utf8').split('\n').forEach((line, i) => {
        for (const m of line.matchAll(TWELVE)) if (!FAKE.has(m[0])) bad.push(`${f}:${i + 1}`);
      });
    }
    expect(bad).toEqual([]);
  });
});

describe('aucun prenom du proprietaire dans le depot', () => {
  const NAME = new RegExp(['Ale', 'xis'].join(''), 'i'); // ecrit en deux morceaux pour que ce fichier ne se declenche pas lui-meme
  it('ecrire « le proprietaire »', () => {
    const list = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
    const bad = list.filter((f) => f !== 'package-lock.json' && !/\.(png|jpe?g|webp|ico|woff2?)$/.test(f) && NAME.test(readFileSync(join(ROOT, f), 'utf8')));
    expect(bad).toEqual([]);
  });
});

describe('aucune photo ni PDF hors des dossiers prevus', () => {
  // Regle RGPD: pas de vraie photo de cours dans git. Seules les pages synthetiques du jeu dore et les icones du front sont permises.
  // web/src/assets/art: illustrations generees (mascotte, matieres, docs/DESIGN3-assets.md), jamais une photo de cours.
  const ALLOWED = [/^golden\/pages\//, /^golden\/source\//, /^web\/public\/icons\//, /^web\/src\/assets\/art\/[a-z0-9_-]+\.webp$/];
  it('jpg, png, webp, heic, pdf seulement dans golden/pages, golden/source, web/public/icons (et les illustrations webp de web/src/assets/art)', () => {
    const list = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
    const bad = list.filter((f) => /\.(jpe?g|png|webp|heic|pdf)$/i.test(f) && !ALLOWED.some((r) => r.test(f)));
    expect(bad).toEqual([]);
  });
});

describe('deploiement dev: Bedrock reel (F6)', () => {
  it('le job deploy-dev passe -c bedrock=real, sinon les Lambdas du traitement utilisent le faux modele (reponse {}) et tout scan echoue en transcription', () => {
    const wf = readFileSync(join(ROOT, '.github/workflows/deploy.yml'), 'utf8');
    const line = wf.split('\n').find((l) => /cdk deploy --all -c env=dev\b/.test(l));
    expect(line).toBeDefined();
    expect(line).toMatch(/-c bedrock=real\b/);
  });
});

describe('workflows: rien de secret dans le resume de run (depot public)', () => {
  // Le resume ($GITHUB_STEP_SUMMARY) est lisible par tous sur un depot public et ::add-mask:: ne le protege pas.
  // shortcut: controle par mots-cles sur le texte du workflow, pas une analyse de flux; a durcir si un workflow doit ecrire un resume.
  const dir = join(ROOT, '.github/workflows');
  const SENSITIVE = /secret|token|password|passwd|code d'invitation|invite|credential|AWS_ACCOUNT_ID/i;
  it('aucun workflow n\'ecrit un secret ou un code dans GITHUB_STEP_SUMMARY', () => {
    const bad: string[] = [];
    for (const name of readdirSync(dir).filter((n) => /\.ya?ml$/.test(n))) {
      const lines = readFileSync(join(dir, name), 'utf8').split('\n');
      lines.forEach((l, i) => {
        if (!l.includes('GITHUB_STEP_SUMMARY')) return;
        // la ligne et les 12 precedentes (bloc echo { ... } >> $GITHUB_STEP_SUMMARY)
        const block = lines.slice(Math.max(0, i - 12), i + 1).join('\n');
        if (SENSITIVE.test(block)) bad.push(`${name}:${i + 1}`);
      });
    }
    expect(bad).toEqual([]);
  });
  it('invite.yml n\'existe plus', () => {
    expect(readdirSync(dir)).not.toContain('invite.yml');
  });
});

describe('limits=off (limites d usage et plafonds de cout coupes): dev seulement', () => {
  const wf = readFileSync(join(ROOT, '.github/workflows/deploy.yml'), 'utf8');
  const [, devJob, prodJob] = wf.split(/^ {2}(?=deploy-dev:|deploy-prod:)/m);
  it('le job deploy-dev passe -c limits=off (retour arriere: retirer cette option)', () => {
    expect(devJob).toMatch(/cdk deploy --all -c env=dev [^\n]*-c limits=off\b/);
  });
  it('le job deploy-prod ne passe ni limits ni QCM_LIMITS_DISABLED', () => {
    expect(prodJob).toContain('cdk deploy --all -c env=prod');
    expect(prodJob).not.toMatch(/limits|LIMITS_DISABLED/i);
  });
  it('aucun autre workflow ne passe limits=off ni QCM_LIMITS_DISABLED', () => {
    const dir = join(ROOT, '.github/workflows');
    for (const name of readdirSync(dir).filter((n) => /\.ya?ml$/.test(n) && n !== 'deploy.yml')) expect(readFileSync(join(dir, name), 'utf8'), name).not.toMatch(/limits=off|LIMITS_DISABLED/);
  });
});

describe('interrupteurs du partage (#34) et de la modification de cours (#90): ouverts ensemble (serveur ET site) en dev et en prod', () => {
  const wf = readFileSync(join(ROOT, '.github/workflows/deploy.yml'), 'utf8');
  const [, devJob, prodJob] = wf.split(/^ {2}(?=deploy-dev:|deploy-prod:)/m);
  it('le job deploy-dev ouvre les deux interrupteurs serveur et les deux du site', () => {
    expect(devJob).toMatch(/cdk deploy --all -c env=dev [^\n]*-c sharePublicEnabled=true\b[^\n]*-c revise=true\b/);
    expect(devJob).toContain("VITE_SHARE_ENABLED: 'true'");
    expect(devJob).toContain("VITE_REVISE_ENABLED: 'true'");
  });
  it('le job deploy-prod ouvre les quatre interrupteurs ENSEMBLE (serveur: deploy et diff; site: build), jamais un seul cote', () => {
    expect(prodJob).toMatch(/cdk deploy --all -c env=prod [^\n]*-c sharePublicEnabled=true\b[^\n]*-c revise=true\b/);
    expect(prodJob).toMatch(/cdk diff -c env=prod [^\n]*-c sharePublicEnabled=true\b[^\n]*-c revise=true\b/);
    expect(prodJob).toContain("VITE_SHARE_ENABLED: 'true'");
    expect(prodJob).toContain("VITE_REVISE_ENABLED: 'true'");
    expect(prodJob).not.toMatch(/sharePublicEnabled=false|revise=false|VITE_(SHARE|REVISE)_ENABLED: '(false|)'/);
  });
  it('le job deploy-prod passe bedrock=real et uaContact, exige UA_CONTACT et ne depend plus de WEB_ORIGIN', () => {
    expect(prodJob).toMatch(/cdk deploy --all -c env=prod [^\n]*-c bedrock=real\b[^\n]*-c uaContact="\$UA_CONTACT"/);
    expect(prodJob).toMatch(/test -n "\$UA_CONTACT"/);
    expect(prodJob).toContain('QCM_ALERT_EMAIL');
    expect(prodJob).not.toMatch(/WEB_ORIGIN|webOrigin/);
  });
  it('le job deploy-prod ne passe JAMAIS limits=off ni evalPath', () => {
    expect(prodJob).not.toMatch(/limits|LIMITS_DISABLED|evalPath/i);
  });
  it('un lancement prod a son propre groupe de concurrence (un prod en attente ne bloque pas le dev)', () => {
    expect(wf).toMatch(/group: deploy-\$\{\{ github\.ref \}\}-\$\{\{ inputs\.target == 'prod' && 'prod' \|\| 'dev' \}\}/);
  });
  it('un lancement manuel prod ne redeploie pas le dev, et le dev reste deploye sur push', () => {
    expect(devJob).toMatch(/!\(github\.event_name == 'workflow_dispatch' && inputs\.target == 'prod'\)/);
    expect(prodJob).not.toMatch(/needs: deploy-dev/);
  });
  it('deploy-prod garde: main seulement, lancement manuel, environnement prod (approbation), cdk diff avant deploy', () => {
    expect(prodJob).toContain("github.ref == 'refs/heads/main'");
    expect(prodJob).toContain("github.event_name == 'workflow_dispatch'");
    expect(prodJob).toContain('environment: prod');
    expect(prodJob).toContain('needs: checks');
    expect(prodJob).toContain("vars.DEPLOY_ENABLED == 'true'");
    const diff = prodJob.indexOf('cdk diff -c env=prod');
    expect(diff).toBeGreaterThan(-1);
    expect(diff).toBeLessThan(prodJob.indexOf('cdk deploy --all -c env=prod'));
  });
  it('aucun autre workflow ni script ne les ouvre', () => {
    const dir = join(ROOT, '.github/workflows');
    for (const name of readdirSync(dir).filter((n) => /\.ya?ml$/.test(n) && n !== 'deploy.yml')) expect(readFileSync(join(dir, name), 'utf8'), name).not.toMatch(/sharePublicEnabled=true|revise=true|VITE_(SHARE|REVISE)_ENABLED: 'true'/);
  });
});

describe('workflows: actions epinglees par SHA, npm ci sans scripts, pas de pull_request_target', () => {
  const dir = join(ROOT, '.github/workflows');
  const files = readdirSync(dir).filter((n) => /\.ya?ml$/.test(n));
  it('chaque `uses:` externe est epingle par un SHA de 40 caracteres (les workflows locaux ./ sont exclus)', () => {
    const bad: string[] = [];
    for (const name of files) for (const l of readFileSync(join(dir, name), 'utf8').split('\n')) {
      const m = /^\s*(?:-\s+)?uses:\s*(\S+)/.exec(l);
      if (m && !m[1].startsWith('./') && !/@[0-9a-f]{40}$/.test(m[1])) bad.push(`${name}: ${m[1]}`);
    }
    expect(bad).toEqual([]);
  });
  it('chaque `npm ci` des jobs de deploiement passe --ignore-scripts', () => {
    const wf = readFileSync(join(dir, 'deploy.yml'), 'utf8');
    const lines = wf.split('\n').filter((l) => /\bnpm ci\b/.test(l) && !l.trim().startsWith('#'));
    expect(lines.length).toBeGreaterThanOrEqual(2);
    for (const l of lines) expect(l).toContain('--ignore-scripts');
  });
  it('aucun workflow n\'utilise pull_request_target', () => {
    for (const name of files) expect(readFileSync(join(dir, name), 'utf8'), name).not.toMatch(/^\s*pull_request_target\b/m);
  });
});

describe('notes de version (web/src/release-notes.json)', () => {
  type Entry = { version: string; date: string; eleves: string[]; parents: string[]; release?: boolean };
  const notes = JSON.parse(readFileSync(join(ROOT, 'web/src/release-notes.json'), 'utf8')) as { releases: Entry[] };
  const num = (v: string) => v.split('.').map(Number);
  it('versions semver strictement decroissantes, dates valides, au moins un point par rubrique', () => {
    expect(notes.releases.length).toBeGreaterThan(0);
    notes.releases.forEach((r, i) => {
      expect(r.version).toMatch(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
      expect(Number.isNaN(Date.parse(r.date))).toBe(false);
      expect(r.eleves.length).toBeGreaterThan(0);
      expect(r.parents.length).toBeGreaterThan(0);
      if (i > 0) {
        const [a, b] = [num(notes.releases[i - 1].version), num(r.version)];
        const k = a.findIndex((x, j) => x !== b[j]);
        expect(k >= 0 && a[k] > b[k], `${r.version} doit etre plus ancienne que ${notes.releases[i - 1].version}`).toBe(true);
      }
    });
  });
  it('phrases courtes (140 caracteres), aucune URL ni adresse e-mail', () => {
    for (const r of notes.releases) for (const t of [...r.eleves, ...r.parents]) {
      expect(t.length, t).toBeLessThanOrEqual(140);
      expect(t, t).not.toMatch(/https?:|www\.|@/i);
    }
  });
});

describe('notes de version: aucune fonction fermee n\'est annoncee', () => {
  // Une note ne decrit que ce qui est reellement ouvert, en dev ET en prod. Un interrupteur du site (web/src/env.ts) absent des deux jobs de
  // deploy.yml est ferme: ses mots-cles sont interdits dans les notes. Ouvrir la fonction (VITE_..._ENABLED: 'true' dans les deux jobs) la permet.
  const CLOSABLE: Record<string, RegExp> = {
    VITE_BUGREPORT_ENABLED: /signal|probl[eè]me|bug/i,
    VITE_REPORTFIX_ENABLED: /signal|valid|corrig|retir|phrase/i,
    VITE_SHARE_ENABLED: /partag/i,
    VITE_REVISE_ENABLED: /modifi/i,
  };
  const deploy = readFileSync(join(ROOT, '.github/workflows/deploy.yml'), 'utf8');
  const jobs = [deploy.split('  deploy-dev:')[1].split('  deploy-prod:')[0], deploy.split('  deploy-prod:')[1]];
  const open = (flag: string) => jobs.every((j) => new RegExp(`^\\s*${flag}: 'true'\\s*$`, 'm').test(j));
  const notes = JSON.parse(readFileSync(join(ROOT, 'web/src/release-notes.json'), 'utf8')) as { releases: { version: string; eleves: string[]; parents: string[] }[] };
  const closed = Object.entries(CLOSABLE).filter(([flag]) => !open(flag));

  it('les interrupteurs connus sont bien lus dans deploy.yml (partage et modification ouverts, signalement et correction fermes)', () => {
    expect(open('VITE_SHARE_ENABLED')).toBe(true);
    expect(open('VITE_REVISE_ENABLED')).toBe(true);
    expect(open('VITE_BUGREPORT_ENABLED')).toBe(false);
    expect(open('VITE_REPORTFIX_ENABLED')).toBe(false);
  });
  it('aucune note ne cite une fonction fermee', () => {
    const bad: string[] = [];
    for (const r of notes.releases) for (const t of [...r.eleves, ...r.parents]) {
      for (const [flag, words] of closed) if (words.test(t)) bad.push(`${r.version}: « ${t} » cite une fonction fermee (${flag})`);
    }
    expect(bad).toEqual([]);
  });
  it('le detecteur attrape bien une note qui annonce le signalement', () => {
    expect(CLOSABLE.VITE_BUGREPORT_ENABLED.test('Dans ton profil, « Signaler un problème » nous prévient.')).toBe(true);
    expect(CLOSABLE.VITE_REPORTFIX_ENABLED.test('Un signalement validé corrige la phrase.')).toBe(true);
  });
});
