// Captures des ecrans cles (proposition design v3). Usage:
//   node e2e/design3/shoot.mjs <sortie> <theme|none>   (serveurs deja lances: voir README du rapport)
// Les captures sont a hauteur d'ecran (pas pleine page): la barre du bas fixe fausse une capture pleine page.
import { chromium } from '../node_modules/@playwright/test/index.mjs';
import { mkdirSync } from 'node:fs';

const [out] = process.argv.slice(2); const theme = 'none';
const WEB = process.env.WEB ?? 'http://127.0.0.1:5190';
const API = process.env.API ?? 'http://127.0.0.1:4030';
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const post = (p, b) => fetch(`${API}${p}`, { method: 'POST', body: JSON.stringify(b ?? {}) });
mkdirSync(out, { recursive: true });

const SIZES = [['390', { width: 390, height: 844 }], ['1280', { width: 1280, height: 800 }]];

async function ctx(browser, vp, role) {
  const c = await browser.newContext({ viewport: vp, locale: 'fr-FR', deviceScaleFactor: 1 });
  if (theme !== 'none') await c.addInitScript((t) => localStorage.setItem('qcm-theme', t), theme);
  const page = await c.newPage();
  await page.goto(WEB + '/');
  await page.getByRole('button', { name: role === 'eleve' ? 'Entrer comme élève' : 'Entrer comme parent' }).click();
  await page.waitForTimeout(700);
  return page;
}
const snap = async (page, name, size, full = false) => {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${out}/${name}-${size}.png`, fullPage: full });
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (ov > 0) console.log(`OVERFLOW ${theme} ${name}-${size}: +${ov}px`);
  if (process.env.AXE) {
    await page.addScriptTag({ path: new URL('../../node_modules/axe-core/axe.min.js', import.meta.url).pathname });
    const r = await page.evaluate(() => axe.run(document, { runOnly: ['color-contrast'] }));
    for (const v of r.violations) for (const n of v.nodes) console.log(`AXE ${theme} ${name}-${size}: ${n.target.join(' ')} ${n.any[0]?.message ?? ''}`);
  }
};
const want = (n) => !only || only.includes(n);

const browser = await chromium.launch();
for (const [size, vp] of SIZES) {
  await post('/__test/reset', { role: 'eleve', family: true, student: true });
  const seeded = await (await post('/__test/seed', {
    folders: ['Brevet blanc'],
    docs: [
      { title: 'La photosynthèse', subject: 'svt', topic: 'Les plantes', questions: 12 },
      { title: 'La Révolution française', subject: 'histoire_geo', topic: '1789', questions: 8 },
      { title: 'La vitesse moyenne', subject: 'maths', topic: 'Vitesse', questions: 10 },
      { title: "L'accord du participe passé", subject: 'francais', topic: 'Grammaire', questions: 6 },
    ],
  })).json();
  const [d1, , d3] = seeded.docs;
  await post('/__test/history', { recent: 8, old: 0 });
  await post('/__test/exo', { seed: { docId: d3, count: 1, pick: 5 } });

  let p = await ctx(browser, vp, 'eleve');
  if (want('accueil')) await snap(p, '01-accueil', size);
  if (want('cours')) { await p.goto(WEB + '/#/docs'); await snap(p, '02-liste-cours', size); }
  if (want('fiche')) { await p.goto(WEB + `/#/doc/${d1}`); await snap(p, '03-fiche', size); }
  if (want('fiche')) { await p.evaluate(() => window.scrollTo(0, 99999)); await snap(p, '03b-fiche-bas', size); }
  if (want('quiz')) {
    await p.goto(WEB + `/#/quiz/${d1}`);
    await p.waitForSelector('.prompt');
    await snap(p, '04-quiz-qcm', size);
    // bonne reponse (le faux serveur renvoie le sujet comme reponse du QCM), puis la question a trous
    await p.locator('.choices button').first().click();
    await p.waitForTimeout(300);
    await snap(p, '04b-quiz-retour', size);
    await p.getByRole('button', { name: /Suivant|Terminer/ }).click();
    await p.waitForTimeout(300);
    if (await p.locator('input').count()) {
      await snap(p, '05-quiz-trous', size);
      await p.locator('input').fill('mauvaise réponse');
      await p.getByRole('button', { name: 'Valider' }).click();
      await p.waitForTimeout(300);
      await snap(p, '05b-quiz-trous-faux', size);
    }
    // finir le quiz
    for (let k = 0; k < 60; k++) {
      if (await p.locator('.result').count()) break;
      const next = p.getByRole('button', { name: /Suivant|Terminer/ });
      if (await next.count()) { await next.click(); await p.waitForTimeout(150); continue; }
      if (await p.locator('.result').count()) break;
      const ch = p.locator('.choices button');
      if (await ch.count()) await ch.first().click();
      else if (await p.locator('input').count()) { await p.locator('input').fill('x'); await p.getByRole('button', { name: 'Valider' }).click(); }
      await p.waitForTimeout(150);
    }
    await p.waitForTimeout(4200);
    await snap(p, '06-quiz-resultat', size);
    // deuxieme test, tout faux: ecran de fin « triste »
    await p.goto(WEB + `/#/quiz/${d1}?size=5`);
    await p.waitForSelector('.prompt');
    for (let k = 0; k < 60; k++) {
      if (await p.locator('.result').count()) break;
      const next = p.getByRole('button', { name: /Suivant|Terminer/ });
      if (await next.count()) { await next.click(); await p.waitForTimeout(150); continue; }
      const ch = p.locator('.choices button');
      if (await ch.count()) await ch.last().click();
      else if (await p.locator('input').count()) { await p.locator('input').fill('x'); await p.getByRole('button', { name: 'Valider' }).click(); }
      await p.waitForTimeout(150);
    }
    await p.waitForTimeout(2500);
    await snap(p, '06b-quiz-resultat-rate', size);
    // un test tout juste de plus pour passer le niveau 1 (stade 2): l'accueil montre alors le monstre, plus l'oeuf
    for (let n = 0; n < 2; n++) {
      await p.goto(WEB + `/#/quiz/${seeded.docs[n === 0 ? 1 : 3]}?size=5`);
      await p.waitForSelector('.prompt');
      for (let k = 0; k < 60; k++) {
        if (await p.locator('.result').count()) break;
        const next = p.getByRole('button', { name: /Suivant|Terminer/ });
        if (await next.count()) { await next.click(); await p.waitForTimeout(120); continue; }
        const ch = p.locator('.choices button');
        if (await ch.count()) await ch.first().click();
        else if (await p.locator('input').count()) { await p.locator('input').fill('x'); await p.getByRole('button', { name: 'Valider' }).click(); }
        await p.waitForTimeout(120);
      }
    }
    await p.goto(WEB + '/');
    await snap(p, '01b-accueil-apres-quiz', size);
  }
  if (want('exercice')) { await p.goto(WEB + `/#/exercice/${d3}.01`); await p.waitForTimeout(600); await snap(p, '07-exercice', size); }
  if (want('jeu')) { await p.goto(WEB + '/#/jeu'); await snap(p, '08-jeu', size); }
  await p.context().close();

  if (want('parent')) {
    await post('/__test/role', { role: 'parent' });
    p = await ctx(browser, vp, 'parent');
    await snap(p, '09-parent', size);
    await p.context().close();
  }
}
await browser.close();
