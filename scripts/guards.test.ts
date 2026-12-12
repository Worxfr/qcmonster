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
  const ALLOWED = [/^golden\/pages\//, /^golden\/source\//, /^web\/public\/icons\//];
  it('jpg, png, webp, heic, pdf seulement dans golden/pages, golden/source, web/public/icons', () => {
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

describe('interrupteurs du partage (#34) et de la modification de cours (#90): ouverts en dev, fermes en prod', () => {
  const wf = readFileSync(join(ROOT, '.github/workflows/deploy.yml'), 'utf8');
  const [, devJob, prodJob] = wf.split(/^ {2}(?=deploy-dev:|deploy-prod:)/m);
  it('le job deploy-dev ouvre les deux interrupteurs serveur et les deux du site', () => {
    expect(devJob).toMatch(/cdk deploy --all -c env=dev [^\n]*-c sharePublicEnabled=true\b[^\n]*-c revise=true\b/);
    expect(devJob).toContain("VITE_SHARE_ENABLED: 'true'");
    expect(devJob).toContain("VITE_REVISE_ENABLED: 'true'");
  });
  it('le job deploy-prod n\'en passe aucun (fermes par defaut)', () => {
    expect(prodJob).toContain('cdk deploy --all -c env=prod');
    expect(prodJob).not.toMatch(/sharePublicEnabled|revise|SHARE_ENABLED|REVISE_ENABLED/);
  });
  it('aucun autre workflow ni script ne les ouvre', () => {
    const dir = join(ROOT, '.github/workflows');
    for (const name of readdirSync(dir).filter((n) => /\.ya?ml$/.test(n) && n !== 'deploy.yml')) expect(readFileSync(join(dir, name), 'utf8'), name).not.toMatch(/sharePublicEnabled=true|revise=true|VITE_(SHARE|REVISE)_ENABLED: 'true'/);
  });
});
