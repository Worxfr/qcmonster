// Flux reel de mise a jour (service worker + bandeau + notes), a lancer a la main: `node e2e/manual/release-update-flow.mjs` depuis la racine.
// Construit deux versions du site (0.2.0 puis 0.3.0 avec une entree de notes en plus), sert la premiere comme CloudFront (fallback SPA en 200,
// no-cache), ouvre le site, bascule sur la seconde et verifie: bandeau, bouton « Voir les nouveautes », notes, rechargement, message unique.
// Le fichier de notes du depot est restaure a la fin. Captures dans $SHOTS (defaut /tmp/release-flow).
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const ROOT = resolve(import.meta.dirname, '../..');
const NOTES = join(ROOT, 'web/src/release-notes.json');
const TMP = '/tmp/qcm-release-flow';
const SHOTS = process.env.SHOTS ?? '/tmp/release-flow';
const PORT = Number(process.env.PORT ?? 5391);
const original = readFileSync(NOTES, 'utf8');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const build = (out) => execFileSync('npx', ['vite', 'build', '--outDir', out, '--emptyOutDir'], { cwd: join(ROOT, 'web'), stdio: 'ignore', env: { ...process.env, VITE_API_URL: 'http://127.0.0.1:9', VITE_AUTH_MODE: '' } });
const fail = (m) => { throw new Error(m); };

rmSync(TMP, { recursive: true, force: true });
mkdirSync(SHOTS, { recursive: true });
let server, browser;
try {
  build(join(TMP, 'v1'));
  const n = JSON.parse(original);
  n.releases.unshift({ version: '0.3.0', date: '2026-12-30', eleves: ['Une nouveauté de test pour toi.'], parents: ['Une nouveauté de test pour les parents.'], release: false });
  writeFileSync(NOTES, JSON.stringify(n, null, 2));
  build(join(TMP, 'v2'));
} finally {
  writeFileSync(NOTES, original);
}
cpSync(join(TMP, 'v1'), join(TMP, 'live'), { recursive: true });
server = createServer((req, res) => {
  const p = join(TMP, 'live', decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const file = existsSync(p) && extname(p) ? p : join(TMP, 'live/index.html'); // fallback SPA: 200 + index.html pour un fichier absent
  res.setHeader('cache-control', 'no-cache');
  res.setHeader('content-type', MIME[extname(file)] ?? 'application/octet-stream');
  res.end(readFileSync(file));
}).listen(PORT, '127.0.0.1');

try {
  browser = await chromium.launch();
  for (const [name, vp] of [['320', { width: 320, height: 640 }], ['390', { width: 390, height: 800 }], ['pc', { width: 1280, height: 800 }]]) {
    rmSync(join(TMP, 'live'), { recursive: true, force: true });
    cpSync(join(TMP, 'v1'), join(TMP, 'live'), { recursive: true });
    const ctx = await browser.newContext({ viewport: vp, locale: 'fr-FR' });
    const page = await ctx.newPage();
    await page.goto(`http://127.0.0.1:${PORT}/`);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload(); // comme un utilisateur de retour: la page est alors controlee par le service worker (sinon le rechargement n'a pas lieu)
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await page.evaluate(() => localStorage.setItem('qcm.release.seen', '0.2.0'));
    if (await page.getByText('Nouvelle version disponible.').count()) fail('bandeau present avant la mise a jour');
    // Deploiement de la version 0.3.0.
    rmSync(join(TMP, 'live'), { recursive: true, force: true });
    cpSync(join(TMP, 'v2'), join(TMP, 'live'), { recursive: true });
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration()).update(); });
    await page.getByText('Nouvelle version disponible.').waitFor({ timeout: 30000 });
    await page.screenshot({ path: `${SHOTS}/b-bandeau-${name}.png` });
    await page.getByRole('button', { name: 'Voir les nouveautés' }).click();
    const dlg = page.getByRole('dialog', { name: 'Ce qui change' });
    await dlg.getByText('Une nouveauté de test pour toi.').waitFor();
    if (await dlg.getByText('0.2.0').count()) fail('la version installee est reannoncee');
    await page.screenshot({ path: `${SHOTS}/b-fenetre-${name}.png` });
    await dlg.getByRole('button', { name: 'Recharger' }).click();
    await page.getByText('QCMonster a changé.').waitFor({ timeout: 40000 }).catch(async (e) => { await page.screenshot({ path: `${SHOTS}/debug.png` }); console.log(await page.evaluate(() => JSON.stringify({ seen: localStorage.getItem('qcm.release.seen'), body: document.body.innerText.slice(0, 300) }))); throw e; });
    await page.screenshot({ path: `${SHOTS}/b-apres-${name}.png` });
    await page.getByRole('link', { name: 'Voir les nouveautés' }).click();
    await page.getByRole('heading', { name: 'Nouveautés', level: 1 }).waitFor();
    await page.getByText('Tu utilises la version 0.3.0.').waitFor();
    await page.reload();
    await page.getByText('Se connecter').first().waitFor({ timeout: 15000 }).catch(() => {});
    if (await page.getByText('QCMonster a changé.').count()) fail('le message revient apres un second rechargement');
    // Notes absentes: le fallback SPA ne doit pas produire de bouton.
    await ctx.close();
    console.log(`OK ${name}`);
  }
} finally {
  await browser?.close();
  server?.close();
  writeFileSync(NOTES, original);
}
