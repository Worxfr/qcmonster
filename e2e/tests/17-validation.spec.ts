import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { fake, login } from '../support/app';
import { isMock } from '../support/env';

// V1 (docs/VALIDATED-design.md): valider le contenu non vérifié, élève puis parent, mobile 320 et 390 puis PC. Les réponses des routes de validation sont
// fabriquées ici (page.route, état local): aucune route réelle, VALIDATION_ENABLED n'est jamais touché. Le site tourne avec VITE_VALIDATION_ENABLED=true
// (playwright.config.ts). Mode mock seulement. Captures facultatives dans V1_SHOTS, relues à la main.
const SHOTS = process.env.V1_SHOTS;
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' };
const ok = (body?: unknown, status = 200) => ({ status, contentType: 'application/json', headers: CORS, body: body === undefined ? '' : JSON.stringify(body) });
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
const T0 = '2026-12-01T10:00:00Z';

type Claim = { claimId: string; text: string; status: string; aRisque: boolean; sources: unknown[]; validation?: { by: 'eleve' | 'parent'; at: string } };
const claim = (claimId: string, status: string, text: string, validation?: Claim['validation']): Claim => ({ claimId, text, status, aRisque: false, sources: [], ...(validation ? { validation } : {}) });

/** Fiche simulée avec son état: validations, lot de questions. */
function fakeDoc(page: Page, docId: string) {
  const st = {
    claims: [
      claim('01', 'verifiee', 'La photosynthèse a lieu dans les chloroplastes.'),
      claim('02', 'non_verifiable', 'La plante rejette du dioxygène pendant la photosynthèse.'),
      claim('03', 'non_verifiable', "L'aire d'un disque vaut $A = \\pi r^2$."),
      claim('04', 'non_verifiable', 'La chlorophylle donne sa couleur verte aux feuilles.', { by: 'parent', at: '2026-12-02T10:00:00Z' } as const),
      claim('05', 'erreur', 'Le dioxygène est absorbé par la plante.'),
    ] as Claim[],
    job: undefined as undefined | 'en_cours' | 'prete' | 'echec',
    calls: [] as string[],
    bodies: [] as unknown[],
  };
  const doc = () => ({
    docId, title: 'La photosynthèse', subject: 'svt', createdAt: T0, summary: 'Résumé.',
    claims: st.claims,
    validatedCount: st.claims.filter((c) => c.validation).length,
    validableCount: st.claims.filter((c) => c.status === 'non_verifiable' && !c.validation).length,
    ...(st.job ? { questionJob: st.job } : {}),
  });
  return { st, doc };
}

for (const dev of [
  { name: '320', viewport: { width: 320, height: 640 } },
  { name: '390', viewport: { width: 390, height: 844 } },
  { name: 'pc', viewport: { width: 1280, height: 900 } },
]) {
  test.describe(`valider le contenu non vérifié (${dev.name})`, () => {
    test.skip(!isMock, 'mode mock seulement');
    test.use({ viewport: dev.viewport });

    async function setup(page: Page, role: 'eleve' | 'parent') {
      await fake.reset({ role });
      const { docs } = await fake.seed({ docs: [{ title: 'La photosynthèse', subject: 'svt' }] });
      const docId = docs[0] as string;
      const f = fakeDoc(page, docId);
      await page.route(new RegExp(`/docs/${docId}$`), (r) => (r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: CORS }) : r.request().method() === 'GET' ? r.fulfill(ok(f.doc())) : r.fallback()));
      await page.route(new RegExp(`/docs/${docId}/claims/validation$`), (r) => {
        const m = r.request().method();
        if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
        const b = r.request().postDataJSON() as { claimIds?: string[]; all?: true };
        f.st.calls.push(m);
        f.st.bodies.push(b);
        const ids = b.all ? f.st.claims.filter((c) => c.status === 'non_verifiable').map((c) => c.claimId) : (b.claimIds ?? []);
        if (m === 'PUT') {
          let n = 0;
          for (const c of f.st.claims) if (ids.includes(c.claimId) && c.status === 'non_verifiable' && !c.validation) { c.validation = { by: role === 'parent' ? 'parent' : 'eleve', at: '2026-12-17T10:00:00Z' }; n++; }
          if (b.all) f.st.job = 'en_cours';
          return r.fulfill(ok({ validated: n, skipped: [], questions: b.all ? 'en_cours' : 'aucune' }));
        }
        let n = 0;
        for (const c of f.st.claims) if (ids.includes(c.claimId) && c.validation) { delete c.validation; n++; }
        return r.fulfill(ok({ removed: n }));
      });
      await page.route(new RegExp(`/docs/${docId}/validated-questions$`), (r) => {
        if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
        f.st.calls.push('POST');
        f.st.job = 'en_cours';
        return r.fulfill(ok({ questionJob: 'en_cours' }, 202));
      });
      await login(page, role);
      return { docId, f };
    }

    test('élève: valider une affirmation, tout valider (avec confirmation), annuler, créer les questions', async ({ page }) => {
      const { docId, f } = await setup(page, 'eleve');
      await page.goto(`/#/doc/${docId}`);
      const sec = page.locator('#a-valider');
      await expect(sec.getByRole('heading', { name: /À valider/ })).toBeVisible();
      // l'erreur et la vérifiée ne sont jamais proposées
      await expect(sec.getByText('Le dioxygène est absorbé par la plante.')).toHaveCount(0);
      await expect(sec.getByText('La photosynthèse a lieu dans les chloroplastes.')).toHaveCount(0);
      await expect(sec.getByText('Validé, non vérifié')).toHaveCount(1);
      await expect(sec.getByText(/Validé par un parent, le 2 déc/)).toBeVisible();
      await expect(sec.locator('.validate-list .math, .validate-list math').first()).toBeVisible(); // la formule est rendue
      await noOverflow(page);
      await shot(page, `eleve-a-valider-${dev.name}`);
      await sec.scrollIntoViewIfNeeded();
      // une affirmation
      await sec.getByRole('button', { name: /^Valider : La plante rejette/ }).click();
      await expect(sec.getByText(/Validé par toi/)).toBeVisible();
      expect(f.st.bodies.at(-1)).toEqual({ claimIds: ['02'] });
      // tout valider: confirmation d'abord
      f.st.claims.find((c) => c.claimId === '02')!.validation = undefined;
      await page.reload();
      await page.locator('#a-valider').getByRole('button', { name: /Tout valider \(2\)/ }).click();
      await expect(page.getByText(/Tu confirmes que ces 2 affirmations sont justes d'après ton cours/)).toBeVisible();
      await noOverflow(page);
      await shot(page, `eleve-confirmation-${dev.name}`);
      const before = f.st.calls.length;
      await page.getByRole('button', { name: /Non, relire/ }).click();
      expect(f.st.calls.length).toBe(before);
      await page.locator('#a-valider').getByRole('button', { name: /Tout valider \(2\)/ }).click();
      await page.getByRole('button', { name: /Oui, tout valider/ }).click();
      await expect(page.getByText(/Création des questions en cours/)).toBeVisible();
      expect(f.st.bodies.at(-1)).toEqual({ all: true });
      await expect(page.locator('#a-valider').getByText('Validé, non vérifié')).toHaveCount(3);
      await shot(page, `eleve-valide-${dev.name}`);
      // annuler une validation
      await page.locator('#a-valider').getByRole('button', { name: /Annuler la validation : La chlorophylle/ }).click();
      await expect(page.locator('#a-valider').getByText('Validé, non vérifié')).toHaveCount(2);
      expect(f.st.bodies.at(-1)).toEqual({ claimIds: ['04'] });
      // la fiche: la pastille est distincte de « Vérifié » (légende et segment)
      await expect(page.locator('.fiche-legend')).toContainText('validé, non vérifié');
      await expect(page.locator('.seg-validee').first()).toBeVisible();
      await expect(page.locator('.seg-verifiee').first()).toBeVisible();
      await noOverflow(page);
      await shot(page, `eleve-fiche-${dev.name}`);
    });

    test('élève: question sur un contenu validé (bandeau), banque vide avec le chemin vers la validation', async ({ page }) => {
      const { docId, f } = await setup(page, 'eleve');
      f.st.claims.forEach((c) => { if (c.claimId === '02') c.validation = { by: 'eleve', at: '2026-12-17T10:00:00Z' }; });
      await page.route(new RegExp(`/docs/${docId}/session`), (r) => (r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: CORS }) : r.fulfill(ok({
        docId, available: 1, short: false, xpRemaining: 50,
        questions: [{ questionId: `${docId}:qcm:01`, kind: 'qcm', prompt: 'Que rejette la plante pendant la photosynthèse ?', choices: ['Du dioxygène', 'Du fer', 'Du sel', 'Du sable'], validated: true }],
      }))));
      await page.goto(`/#/quiz/${docId}`);
      await expect(page.locator('.question-validated')).toContainText("D'après ton cours, non vérifié dans des sources");
      await noOverflow(page);
      await shot(page, `eleve-question-validee-${dev.name}`);
      // banque vide: le message d'origine + le chemin vers la validation
      await page.unroute(new RegExp(`/docs/${docId}/session`));
      await page.route(new RegExp(`/docs/${docId}/session`), (r) => (r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: CORS }) : r.fulfill(ok({ docId, questions: [], available: 0, short: true, xpRemaining: 50 }))));
      f.st.claims.forEach((c) => { delete c.validation; if (c.claimId === '01') c.status = 'non_verifiable'; }); // plus rien de vérifié: banque vide
      await page.goto('/#/');
      await page.goto(`/#/quiz/${docId}`);
      await page.reload();
      await expect(page.getByText(/Rien dans cette fiche n'a pu être vérifié dans des sources/)).toBeVisible();
      await expect(page.getByText(/Tu peux valider ce que ton cours dit/)).toBeVisible();
      await noOverflow(page);
      await shot(page, `eleve-banque-vide-${dev.name}`);
      await page.getByRole('button', { name: /Voir ce que je peux valider/ }).click();
      await expect(page.locator('#a-valider')).toBeVisible();
      await expect(page).toHaveURL(/#\/doc\/.*\/valider/);
    });

    test('parent: valider, voir qui a validé, annuler', async ({ page }) => {
      const { docId, f } = await setup(page, 'parent');
      await page.goto(`/#/valider/${docId}`);
      await expect(page.getByText(/L'élève verra que c'est validé par un parent/)).toBeVisible();
      await expect(page.locator('#a-valider').getByText(/Validé par toi, le 2 déc/)).toBeVisible(); // validé par « un parent »: c'est le parent lui-même
      await noOverflow(page);
      await shot(page, `parent-${dev.name}`);
      await page.locator('#a-valider').getByRole('button', { name: /^Valider : La plante rejette/ }).click();
      await expect(page.locator('#a-valider').getByText('Validé, non vérifié')).toHaveCount(2);
      expect(f.st.bodies.at(-1)).toEqual({ claimIds: ['02'] });
      await page.locator('#a-valider').getByRole('button', { name: /Tout annuler/ }).click();
      await expect(page.locator('#a-valider').getByText('Validé, non vérifié')).toHaveCount(0);
      await shot(page, `parent-annule-${dev.name}`);
    });
  });
}
