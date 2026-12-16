// Captures de TOUS les ecrans (design v3, refonte complete). Usage:
//   WEB=http://127.0.0.1:5190 API=http://127.0.0.1:4030 WEB_REAL=http://127.0.0.1:5191 node e2e/design3/shoot-full.mjs <sortie>
// 5190: site en connexion simulee (mock). 5191: meme site SANS mock (formulaire de connexion reel, aucune requete envoyee).
// Les captures sont a hauteur d'ecran; AXE=1 lance la regle color-contrast; un debordement horizontal est signale.
import { chromium } from '../node_modules/@playwright/test/index.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';

const [out] = process.argv.slice(2);
const WEB = process.env.WEB ?? 'http://127.0.0.1:5190';
const REAL = process.env.WEB_REAL ?? 'http://127.0.0.1:5191';
const API = process.env.API ?? 'http://127.0.0.1:4030';
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const post = (p, b) => fetch(`${API}${p}`, { method: 'POST', body: JSON.stringify(b ?? {}) });
mkdirSync(out, { recursive: true });
mkdirSync('/tmp/d3photos', { recursive: true });
const ALL_SIZES = [['320', { width: 320, height: 640 }], ['390', { width: 390, height: 844 }], ['1280', { width: 1280, height: 800 }]];
const SIZES = process.env.SIZES ? ALL_SIZES.filter(([n]) => process.env.SIZES.split(',').includes(n)) : ALL_SIZES;
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
const ok = (body, status = 200) => ({ status, contentType: 'application/json', headers: CORS, body: body === undefined ? '' : JSON.stringify(body) });

let SIZE = '390';
const snap = async (page, name, keepScroll = false) => {
  if (!keepScroll && !page.__scrolled) await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/${name}-${SIZE}.png` });
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (ov > 0) {
    const off = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1 && getComputedStyle(e).position !== 'fixed').slice(0, 6).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}(${Math.round(e.getBoundingClientRect().right)})`));
    console.log(`OVERFLOW ${name}-${SIZE}: +${ov}px ${off.join(' ')}`);
  }
  if (process.env.AXE) {
    await page.addScriptTag({ path: new URL('../../node_modules/axe-core/axe.min.js', import.meta.url).pathname });
    const r = await page.evaluate(() => axe.run(document, { runOnly: ['color-contrast'] }));
    for (const v of r.violations) for (const n of v.nodes) console.log(`AXE ${name}-${SIZE}: ${n.target.join(' ')} ${n.any[0]?.message ?? ''}`);
  }
};
const want = (n) => !only || only.includes(n);
const step = async (name, fn) => {
  if (!want(name)) return;
  try { await fn(); } catch (e) { console.log(`ERREUR ${name}-${SIZE}: ${String(e.message ?? e).split('\n')[0]}`); }
};

async function ctx(browser, vp, role, base = WEB) {
  const c = await browser.newContext({ viewport: vp, locale: 'fr-FR', deviceScaleFactor: 1 });
  const page = await c.newPage();
  page.on('dialog', (d) => void d.accept());
  await page.goto(base + '/');
  if (role) {
    await page.getByRole('button', { name: role === 'eleve' ? 'Entrer comme élève' : role === 'admin' ? 'Entrer comme administrateur' : 'Entrer comme parent' }).click();
    await page.waitForTimeout(700);
  }
  return page;
}
async function photos(page, n, prefix = 'cours') {
  const lines = [
    ['La photosynthèse est le processus par lequel les plantes vertes fabriquent leur matière avec la lumière du soleil.', 'Elle se déroule dans les chloroplastes, des organites riches en chlorophylle.'],
    ['La Révolution française commence en 1789 avec la prise de la Bastille.', "Le 26 août 1789, l'Assemblée adopte la Déclaration des droits de l'homme et du citoyen."],
    ['Le 21 janvier 1793, le roi Louis XVI est condamné et exécuté.'],
  ];
  const out2 = [];
  for (let i = 0; i < n; i++) {
    const b64 = await page.evaluate((ls) => {
      const c = document.createElement('canvas'); c.width = 900; c.height = 1200;
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 900, 1200); g.fillStyle = '#111'; g.font = '32px sans-serif';
      let y = 90;
      for (const l of ls) { let row = ''; for (const w of l.split(' ')) { if (g.measureText(`${row} ${w}`).width > 800) { g.fillText(row, 50, y); y += 50; row = w; } else row = row ? `${row} ${w}` : w; } g.fillText(row, 50, y); y += 90; }
      return c.toDataURL('image/png').split(',')[1];
    }, lines[i % lines.length]);
    const f = `/tmp/d3photos/${prefix}-${i + 1}.png`;
    writeFileSync(f, Buffer.from(b64, 'base64'));
    out2.push(f);
  }
  return out2;
}
async function copiePhotos(page, n) {
  const out2 = [];
  for (let i = 0; i < n; i++) {
    const b64 = await page.evaluate((k) => {
      const c = document.createElement('canvas'); c.width = 600; c.height = 800;
      const g = c.getContext('2d'); g.fillStyle = '#fffef8'; g.fillRect(0, 0, 600, 800); g.strokeStyle = '#c7d2fe';
      for (let y = 60; y < 800; y += 40) { g.beginPath(); g.moveTo(0, y); g.lineTo(600, y); g.stroke(); }
      g.fillStyle = '#1e3a8a'; g.font = '30px cursive'; g.fillText(`Page ${k}`, 40, 50); g.fillText('v = d / t = 30 / 1,5', 40, 130); g.fillText('v = 20 km/h', 40, 210);
      return c.toDataURL('image/jpeg', 0.6).split(',')[1];
    }, i + 1);
    const f = `/tmp/d3photos/copie-${i + 1}.jpg`;
    writeFileSync(f, Buffer.from(b64, 'base64'));
    out2.push(f);
  }
  return out2;
}
async function playQuiz(p, { perfect }) {
  for (let k = 0; k < 60; k++) {
    if (await p.locator('.result').count()) return;
    const next = p.getByRole('button', { name: /Suivant|Terminer/ });
    if (await next.count()) { await next.click(); await p.waitForTimeout(150); continue; }
    const ch = p.locator('.choices button');
    if (await ch.count()) {
      if (perfect) await p.locator('.choices button', { hasText: /^\s*A?\s*Bonne/ }).first().click().catch(async () => ch.first().click());
      else await ch.last().click();
    } else if (await p.locator('input').count()) {
      let v = 'x';
      if (perfect) { const t = await p.locator('.prompt').innerText(); const m = /(\d+)\s*:/.exec(t); v = m ? `mot${m[1]}` : 'x'; }
      await p.locator('input').fill(v);
      await p.getByRole('button', { name: 'Valider' }).click();
    }
    await p.waitForTimeout(150);
  }
}

const browser = await chromium.launch();

// ---------- Ecrans hors connexion (formulaire reel, aucune requete envoyee) ----------
for (const [size, vp] of SIZES) {
  SIZE = size;
  await step('auth', async () => {
    const p = await ctx(browser, vp, null, REAL);
    await snap(p, '10-connexion');
    await p.goto(REAL + '/#/inscription'); await p.waitForTimeout(400); await snap(p, '11-inscription');
    await p.goto(REAL + '/#/mot-de-passe-oublie'); await p.waitForTimeout(400); await snap(p, '12-mot-de-passe-oublie');
    await p.goto(REAL + '/#/politique'); await p.waitForTimeout(400); await snap(p, '13-politique');
    await p.goto(REAL + '/activer#token=' + 'a'.repeat(32)); await p.waitForTimeout(600); await snap(p, '14-activation');
    await p.context().close();
  });
}

// ---------- Ecrans eleve ----------
for (const [size, vp] of SIZES) {
  SIZE = size;
  await post('/__test/reset', { role: 'eleve', family: true, student: true });
  const seeded = await (await post('/__test/seed', {
    folders: ['Brevet blanc', 'Contrôle de lundi'],
    docs: [
      { title: 'La photosynthèse', subject: 'svt', topic: 'Les plantes', questions: 12, folder: 'Brevet blanc' },
      { title: 'La Révolution française', subject: 'histoire_geo', topic: '1789', questions: 8 },
      { title: 'La vitesse moyenne', subject: 'maths', topic: 'Vitesse', questions: 10 },
      { title: "L'accord du participe passé", subject: 'francais', topic: 'Grammaire', questions: 6 },
      { title: 'Absorbance et loi de Beer-Lambert', subject: 'physique', topic: 'Spectrophotométrie', questions: 6 },
    ],
  })).json();
  const [d1, d2, d3, , d5] = seeded.docs;
  await post('/__test/history', { recent: 8, old: 4 });
  await post('/__test/exo', { seed: { docId: d3, count: 2, pick: 0 } });
  await post('/__test/exo', { seed: { docId: d5, count: 1, pick: 5 } });
  let p = await ctx(browser, vp, 'eleve');

  await step('accueil', async () => { await snap(p, '20-accueil'); });
  await step('docs', async () => { await p.goto(WEB + '/#/docs'); await snap(p, '21-liste-cours'); });
  await step('dossiers', async () => {
    await p.goto(WEB + '/#/folders'); await snap(p, '22-dossiers');
    const f = (await (await fetch(`${API}/folders`, { headers: { authorization: 'x' } }).catch(() => null))?.json?.().catch(() => null))?.items?.[0];
    await p.goto(WEB + '/#/docs'); await p.waitForTimeout(300);
  });
  await step('fiche', async () => {
    await p.goto(WEB + `/#/doc/${d1}`); await snap(p, '23-fiche');
    await p.evaluate(() => window.scrollTo(0, 99999)); await snap(p, '23b-fiche-bas', true);
  });
  await step('quiz', async () => {
    await p.goto(WEB + `/#/quiz/${d2}?size=5`); await p.waitForSelector('.prompt');
    await snap(p, '24-quiz-qcm');
    await p.locator('.choices button').first().click(); await p.waitForTimeout(350);
    await snap(p, '24b-quiz-bonne-reponse');
    await p.getByRole('button', { name: /Suivant|Terminer/ }).click(); await p.waitForTimeout(300);
    if (await p.locator('input').count()) {
      await snap(p, '25-quiz-trous');
      await p.locator('input').fill('mauvaise réponse'); await p.getByRole('button', { name: 'Valider' }).click(); await p.waitForTimeout(350);
      await snap(p, '25b-quiz-trous-faux');
    }
    await playQuiz(p, { perfect: false }); await p.waitForTimeout(2500); await snap(p, '26-resultat-triste');
    await p.goto(WEB + `/#/quiz/${d3}?size=5`); await p.waitForSelector('.prompt');
    await playQuiz(p, { perfect: true }); await p.waitForTimeout(2800); await snap(p, '27-resultat-fete');
    // deux tests parfaits de plus: 50 XP, niveau 1, le monstre sort de l'oeuf (stade 2)
    for (const d of [d5, d1]) { await p.goto(WEB + `/#/quiz/${d}?size=5`); await p.waitForSelector('.prompt'); await playQuiz(p, { perfect: true }); await p.waitForTimeout(500); }
    await p.goto(WEB + '/#/'); await p.waitForTimeout(900); await snap(p, '20b-accueil-niveau-1');
    await p.goto(WEB + `/#/entrainement?docIds=${d1},${d2}`); await p.waitForTimeout(600); await snap(p, '28-entrainement');
  });
  await step('exercices', async () => {
    await p.goto(WEB + `/#/exercices/${d3}`); await snap(p, '30-exercices');
    await p.goto(WEB + `/#/exercice/${d3}.01`); await p.waitForTimeout(500); await snap(p, '31-exercice');
    await p.evaluate(() => window.scrollTo(0, 99999)); await snap(p, '31b-exercice-bas', true);
    await p.goto(WEB + `/#/exercice/${d5}.01`); await p.waitForTimeout(500); await snap(p, '31c-exercice-chimie');
  });
  await step('copie', async () => {
    const send = async (docExo) => {
      await p.goto(WEB + `/#/exercice/${docExo}`); await p.waitForTimeout(500);
      await post('/__test/exo', { skewMs: 61000 });
      const files = await copiePhotos(p, 2);
      await p.getByLabel('Choisir des photos dans la galerie').setInputFiles(files);
      await p.waitForTimeout(400);
    };
    await send(`${d3}.01`); await snap(p, '32-exercice-copie-prete');
    await p.getByRole('button', { name: /Rendre ma copie/ }).click();
    await p.waitForURL(/#\/copie\//); await snap(p, '33-copie-attente');
    await p.waitForSelector('text=Voilà ton retour', { timeout: 20000 }); await p.waitForTimeout(500);
    await snap(p, '34-copie-correction');
    await p.evaluate(() => window.scrollTo(0, 99999)); await snap(p, '34b-copie-correction-bas', true);
    await post('/__test/exo', { horsSujet: 1 });
    await send(`${d3}.02`);
    await p.getByRole('button', { name: /Rendre ma copie/ }).click();
    await p.waitForURL(/#\/copie\//); await p.waitForSelector('text=pas la bonne copie', { timeout: 20000 });
    await snap(p, '35-copie-hors-sujet');
    await post('/__test/exo', { illisible: 1 });
    await send(`${d3}.02`);
    await p.getByRole('button', { name: /Rendre ma copie/ }).click();
    await p.waitForURL(/#\/copie\//); await p.waitForSelector("text=n'arrive pas à lire", { timeout: 20000 });
    await snap(p, '36-copie-illisible');
  });
  await step('tests', async () => {
    await p.goto(WEB + '/#/tests'); await snap(p, '40-tests');
    await p.locator('a.test-row').first().click(); await p.waitForTimeout(600); await snap(p, '41-test-detail');
  });
  await step('jeu', async () => {
    await p.goto(WEB + '/#/jeu'); await snap(p, '50-jeu');
    await p.evaluate(() => window.scrollTo(0, 700)); await snap(p, '50b-jeu-badges', true);
    await p.goto(WEB + '/#/profil'); await snap(p, '51-profil');
  });
  await step('scan', async () => {
    await p.goto(WEB + '/#/scan'); await snap(p, '60-scan');
    const files = await photos(p, 3);
    await p.locator('input[type=file][multiple]').setInputFiles(files);
    await p.waitForTimeout(500); await snap(p, '61-scan-photos');
    await post('/__test/suggest', { on: true });
    await p.getByRole('button', { name: /^Envoyer 3 pages?$/ }).click();
    await p.waitForURL(/#\/job\//, { timeout: 30000 });
    await p.waitForTimeout(300); await snap(p, '62-job-lecture');
    await p.waitForSelector("text=Vérifie ce que j'ai lu", { timeout: 30000 }); await p.waitForTimeout(800);
    await snap(p, '63-relecture');
    await p.evaluate(() => window.scrollTo(0, 900)); await snap(p, '63b-relecture-bas', true);
  });
  await step('jobdone', async () => {
    // confirmer: 2 fiches
    const sentence = p.locator('button.cf-sent').nth(1);
    await sentence.click(); const box = p.locator('textarea.cf-text'); const before = await box.inputValue();
    await box.fill(before.replace('chloropastes', 'chloroplastes')); await box.press('Enter');
    const tabs = p.getByRole('tab'); const nTabs = (await tabs.count()) || 1;
    const subjects = { 1: ['svt', 'La photosynthèse'], 2: ['histoire_geo', 'La Révolution française'] }; const done = new Set();
    for (let i = 0; i < nTabs && done.size < 2; i++) {
      if ((await tabs.count()) > 0) await tabs.nth(i).click();
      for (const k of [1, 2]) {
        const band = p.getByRole('group', { name: `Fiche ${k}`, exact: true });
        if (done.has(k) || (await band.count()) === 0) continue;
        await band.getByLabel('Matière').selectOption(subjects[k][0]); await band.getByLabel('Sujet').fill(subjects[k][1]); done.add(k);
      }
    }
    await p.getByRole('button', { name: /C'est bon, fais \d+ fiches?/ }).click();
    await p.waitForSelector('text=Ta fiche est prête', { timeout: 30000 }); await p.waitForTimeout(600);
    await snap(p, '64-job-fiches-pretes');
    await p.getByRole('button', { name: /Voir le cours complet/ }).click(); await p.waitForTimeout(800);
    await snap(p, '65-cours-complet');
    await p.evaluate(() => window.scrollTo(0, 700)); await snap(p, '65b-cours-complet-bas', true);
  });
  await step('annule', async () => {
    await p.goto(WEB + '/#/scan');
    const files = await photos(p, 1); await p.locator('input[type=file][multiple]').setInputFiles(files);
    await p.getByRole('button', { name: /^Envoyer 1 page$/ }).click(); await p.waitForURL(/#\/job\//);
    await p.waitForSelector("text=Vérifie ce que j'ai lu", { timeout: 30000 });
    await p.getByRole('button', { name: 'Annuler et récupérer mes pages' }).click();
    await p.getByRole('button', { name: 'Oui, annuler le scan' }).click(); await p.waitForTimeout(600);
    await snap(p, '66-job-annule');
  });
  await step('modifier', async () => {
    const S = (id, text) => ({ id, text });
    const COURS = {
      coursId: 'C1', createdAt: '2026-12-01T10:00:00Z', pages: 1,
      texts: [{ page: 1, sentences: [S('p1-s1', 'La cellule'), S('p1-s2', 'La cellule est la plus petite unité du vivant.'), S('p1-s3', "Le noyau contient l'ADN et il dirige la vie de la cellule."), S('p1-s4', 'Elle est entourée par une membrane qui protège son contenu.')] }],
      blocks: [{ id: 'b1', kind: 'titre', level: 1, sentenceIds: ['p1-s1'] }, { id: 'b2', kind: 'paragraphe', sentenceIds: ['p1-s2', 'p1-s3', 'p1-s4'] }],
      sections: [{ fromSentenceId: 'p1-s1', subject: 'svt', topic: 'La cellule', status: 'fiche', docId: 'D1' }], marks: [],
    };
    await p.route('**/cours/C1', (r) => r.fulfill(ok(COURS)));
    await p.goto(WEB + '/#/cours/C1/modifier'); await p.waitForTimeout(800); await snap(p, '67-modifier-cours');
    await p.locator('button.cf-sent').nth(2).click(); await p.waitForTimeout(300); await snap(p, '67b-modifier-cours-phrase');
  });
  await step('partage', async () => {
    const TOKEN = 'AbCdEfGhIjKlMnOpQrStUv'; const T0 = '2026-12-01T10:00:00Z'; const T1 = '2026-12-08T10:00:00Z';
    const qs = [
      ...Array.from({ length: 7 }, (_, k) => ({ questionId: `${d1}:q${k}`, kind: 'qcm', prompt: `Où se déroule la photosynthèse, question ${k + 1} ?`, choices: ['a', 'b', 'c', 'd'], answer: 0, shareable: true })),
      { questionId: `${d1}:x1`, kind: 'qcm', shareable: false, reason: 'a_jouer' },
    ];
    let shares = [];
    await p.route('**/docs/*/shareable', (r) => r.fulfill(ok({ questions: qs })));
    await p.route('**/me/shares', (r) => {
      const m = r.request().method();
      if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
      if (m === 'POST') { const c = r.request().postDataJSON(); shares = [{ shareId: 'SH1', title: c.title, count: c.questionIds.length, createdAt: T0, expiresAt: T1, state: 'actif', reads: 3, reports: 0, outdated: false }, { shareId: 'SH2', title: 'Vieux QCM', count: 5, createdAt: T0, expiresAt: T0, state: 'actif', reads: 1, reports: 1, outdated: true }]; return r.fulfill(ok({ shareId: 'SH1', token: TOKEN, expiresAt: T1 }, 201)); }
      return r.fulfill(ok({ shares }));
    });
    await p.goto(WEB + `/#/partager/${d1}`); await p.waitForTimeout(800);
    await p.getByLabel(/Titre du QCM/).fill('La photosynthèse en 5 questions');
    const boxes = p.locator('.share-pick input[type=checkbox]:not([disabled])');
    for (let k = 0; k < 5; k++) await boxes.nth(k).check();
    await snap(p, '70-partager-creer');
    await p.getByRole('button', { name: /Créer le lien/ }).click(); await p.waitForTimeout(800); await snap(p, '71-partager-lien-pret');
    await p.goto(WEB + '/#/partages'); await p.waitForTimeout(600); await snap(p, '72-mes-liens');
  });
  await p.context().close();

  // page publique (sans compte)
  await step('public', async () => {
    const q = (await ctx(browser, vp, null, WEB)); const page = q;
    const QUIZ = { title: 'La photosynthèse en 5 questions', subject: 'svt', expiresAt: '2026-12-31T10:00:00Z', questions: [
      { kind: 'qcm', prompt: 'Où se déroule la photosynthèse ?', choices: ['Dans les chloroplastes', 'Dans le noyau', 'Dans les ribosomes', 'Dans les mitochondries'], answer: 0 },
      { kind: 'gap', prompt: 'La plante rejette du ___ pendant la photosynthèse.', expected: 'dioxygène' },
      { kind: 'qcm', prompt: 'Que consomme la plante ?', choices: ['Du dioxyde de carbone', 'Du diazote', "De l'hélium", 'Du néon'], answer: 0 },
    ] };
    await page.addInitScript(() => { Math.random = () => 0.999999; });
    await page.route('**/shares/open', (r) => (r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: CORS }) : r.fulfill(ok(QUIZ))));
    await page.goto(`${WEB}/p#t=AbCdEfGhIjKlMnOpQrStUv`); await page.waitForTimeout(800); await snap(page, '73-public-accueil');
    await page.getByRole('button', { name: /C'est parti/ }).click(); await page.waitForTimeout(300);
    await page.getByRole('button', { name: /Dans les chloroplastes/ }).click(); await page.waitForTimeout(400); await snap(page, '74-public-bonne-reponse');
    await page.getByRole('button', { name: /Suivant/ }).click(); await page.locator('input').fill('oxygène'); await page.getByRole('button', { name: 'Valider' }).click();
    await page.waitForTimeout(400); await snap(page, '75-public-faux');
    await page.getByRole('button', { name: /Suivant/ }).click(); await page.getByRole('button', { name: /Du dioxyde/ }).click(); await page.getByRole('button', { name: /Terminer/ }).click();
    await page.waitForTimeout(800); await snap(page, '76-public-fin');
    await page.context().close();
  });
}

// ---------- Parent, administrateur, cas particuliers ----------
for (const [size, vp] of SIZES) {
  SIZE = size;
  await step('parent', async () => {
    await post('/__test/reset', { role: 'parent', family: true, student: true });
    await post('/__test/seed', { docs: [{ title: 'La photosynthèse', subject: 'svt', questions: 8 }, { title: 'La vitesse moyenne', subject: 'maths', questions: 8 }] });
    await post('/__test/history', { recent: 8, old: 3 });
    const p = await ctx(browser, vp, 'parent');
    await snap(p, '80-parent');
    await p.evaluate(() => window.scrollTo(0, 1100)); await snap(p, '80b-parent-bas', true);
    await p.goto(WEB + '/#/'); await p.waitForTimeout(500);
    await p.locator('a', { hasText: /^.*Suivi de/ }).first().click(); await p.waitForTimeout(800); await snap(p, '81-suivi');
    await p.evaluate(() => window.scrollTo(0, 800)); await snap(p, '81b-suivi-bas', true);
    await p.goto(WEB + '/#/'); await p.waitForTimeout(400);
    await p.locator('a', { hasText: /Les cours de/ }).first().click(); await p.waitForTimeout(800); await snap(p, '82-parent-cours-eleve');
    await p.context().close();
  });
  await step('parent2', async () => {
    await post('/__test/reset', { role: 'parent', family: false });
    const p = await ctx(browser, vp, 'parent'); await p.waitForTimeout(500); await snap(p, '83-creer-famille'); await p.context().close();
    await post('/__test/reset', { role: 'parent', family: true, student: true });
    await post('/__test/policy', { outdated: true });
    const p2 = await ctx(browser, vp, 'parent'); await p2.waitForTimeout(500); await snap(p2, '84-politique-changee'); await p2.context().close();
    await post('/__test/policy', { outdated: false });
  });
  await step('admin', async () => {
    await post('/__test/reset', { role: 'eleve', family: true, student: true });
    const p = await ctx(browser, vp, 'admin');
    await p.route('**/admin/invitations', (r) => (r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: CORS }) : r.fulfill(ok({ code: 'QCM-7K2F-9XPA-4D1M', expiresAt: '2026-12-31T10:00:00Z', remainingToday: 4 }, 201))));
    await p.goto(WEB + '/#/admin'); await p.waitForTimeout(700); await snap(p, '85-admin');
    const b = p.getByRole('button', { name: /Générer un code/ });
    if (await b.count()) { await b.click(); await p.waitForTimeout(700); await snap(p, '85b-admin-code'); }
    await p.context().close();
  });
}
await browser.close();
console.log('FIN');
