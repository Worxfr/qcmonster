import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { fake, login } from '../support/app';
import { isMock } from '../support/env';

// #169: le parent corrige ou retire une phrase signalee. Reponses de l'API fabriquees ici (page.route): aucune route reelle, aucun appel Bedrock.
// Le site tourne avec VITE_REPORTFIX_ENABLED=true (playwright.config.ts). Mode mock seulement. Captures facultatives dans REPORTFIX_SHOTS, relues a la main.
const SHOTS = process.env.REPORTFIX_SHOTS;
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
const ok = (body?: unknown, status = 200) => ({ status, contentType: 'application/json', headers: CORS, body: body === undefined ? '' : JSON.stringify(body) });
const T0 = '2026-12-01T10:00:00Z';
const OLD = 'Elle se déroule dans les chloroplastes des cellules végétales.';
const NEW = 'Elle se déroule dans les chloroplastes des cellules végétales vertes.';
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
const ITEM = { reportId: 'R1', docId: 'D1', docTitle: 'La photosynthèse', studentId: 'stu1', studentName: 'Lila', claimId: '02', comment: 'Il manque le mot « vertes » dans la phrase.', status: 'ouvert', createdAt: T0, hasSentence: true };

for (const dev of [
  { name: 'pc', viewport: { width: 1280, height: 900 } },
  { name: 'mobile', viewport: { width: 390, height: 844 } },
  { name: 'petit', viewport: { width: 320, height: 640 } },
]) {
  test.describe(`signalements du parent (${dev.name})`, () => {
    test.skip(!isMock, 'mode mock seulement');
    test.use({ viewport: dev.viewport });

    async function setup(page: Page, o: { proposal?: Record<string, unknown> | 'indispo' } = {}) {
      await fake.reset({ role: 'parent' });
      const st = { status: 'ouvert', fix: undefined as undefined | { state: string; action: string }, polls: 0, applied: null as unknown, validated: [] as string[], validateWhileRunning: 0, undone: 0, proposals: 0 };
      const detail = () => ({
        ...ITEM, status: st.status, ...(st.fix ? { fix: st.fix } : {}),
        sentence: { text: OLD }, previewHash: 'abcdef012345', impact: { questionsRemoved: 2 },
      });
      const route = (pat: string, fn: (m: string, body: unknown) => unknown) => page.route(pat, (r) => {
        const m = r.request().method();
        if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
        return r.fulfill(fn(m, r.request().postDataJSON()) as ReturnType<typeof ok>);
      });
      await route('**/family/reports?*', () => ok({ items: st.status === 'ouvert' ? [{ ...ITEM, ...(st.fix ? { fix: st.fix } : {}) }] : [] }));
      await route('**/reports/R1', () => {
        if (st.fix?.state === 'en_cours' && ++st.polls >= 2) st.fix = { ...st.fix, state: 'termine' };
        return ok(detail());
      });
      await route('**/reports/R1/proposal', () => {
        st.proposals++;
        if (o.proposal === 'indispo') return ok({ proposal: { action: 'aucune', erreur: 'indisponible' } });
        return ok({ proposal: o.proposal ?? { action: 'corriger', texte: NEW, raison: 'Il manque un mot.' } });
      });
      await route('**/reports/R1/apply', (_m, body) => { st.applied = body; st.fix = { state: 'en_cours', action: (body as { action: string }).action }; return ok({ reportId: 'R1', status: 'ouvert', fix: st.fix }, 202); });
      await route('**/reports/R1/validate', (_m, body) => { const d = (body as { decision: string }).decision; if (st.fix?.state === 'en_cours') { st.validateWhileRunning++; return ok({ code: 'etat_invalide', message: 'La correction n’est pas terminée' }, 409); } st.validated.push(d); st.status = d; return ok({ reportId: 'R1', status: d }); });
      await route('**/reports/R1/undo', () => { st.undone++; st.fix = undefined; st.status = 'ouvert'; return ok({ reportId: 'R1', status: 'ouvert' }); });
      return st;
    }

    test('corriger: proposition modifiable, aperçu des changements, application, paiement après la fin, annulation', async ({ page }) => {
      const st = await setup(page);
      page.on('dialog', (d) => void d.accept());
      await login(page, 'parent');
      await page.getByRole('link', { name: /Corriger ou retirer une phrase/ }).click();
      await expect(page.getByRole('heading', { name: 'Signalements' })).toBeVisible();
      await expect(page.getByText('Il manque le mot « vertes »')).toBeVisible();
      await expect(page.locator('body')).not.toContainText('chloroplastes'); // aucun texte de cours dans la liste
      await noOverflow(page);
      await shot(page, `liste-${dev.name}`);
      await page.locator('.rf-row').click();
      await expect(page.locator('.rf-sentence')).toHaveText(OLD);
      await expect(page.getByLabel(/Nouvelle phrase/)).toHaveValue(NEW); // proposition du modele, modifiable
      expect(st.proposals).toBe(1);
      await expect(page.locator('.rf-diff ins')).toContainText('vertes.');
      await expect(page.getByText(/2 questions sur cette phrase seront retirées/)).toBeVisible();
      await noOverflow(page);
      await shot(page, `detail-corriger-${dev.name}`);
      const edited = NEW.replace('vertes', 'vertes (chlorophylle)');
      await page.getByLabel(/Nouvelle phrase/).fill(edited);
      await page.getByRole('button', { name: 'Appliquer la correction' }).click();
      await expect(page.getByText(/vérifiée dans des sources/)).toBeVisible();
      expect(st.applied).toEqual({ action: 'corriger', text: edited, previewHash: 'abcdef012345' });
      expect(st.validated).toEqual([]); // pas d'XP tant que la correction n'est pas finie
      await shot(page, `en-cours-${dev.name}`);
      await expect(page.getByRole('button', { name: /Annuler la correction/ })).toBeVisible({ timeout: 15_000 });
      expect(st.validated).toEqual(['valide']); // payé une fois, après la fin
      expect(st.validateWhileRunning).toBe(0); // jamais demandé pendant la correction
      await expect(page.getByRole('status')).toContainText('points');
      await noOverflow(page);
      await shot(page, `termine-${dev.name}`);
      await page.getByRole('button', { name: /Annuler la correction/ }).click();
      await expect(page.getByRole('button', { name: 'Appliquer la correction' })).toBeVisible();
      expect(st.undone).toBe(1);
    });

    test('retirer, puis garder tel quel (rejet sans application)', async ({ page }) => {
      const st = await setup(page, { proposal: { action: 'retirer', raison: 'Phrase fausse.' } });
      await login(page, 'parent');
      await page.goto('/#/signalements/R1');
      await expect(page.getByLabel('Retirer la phrase')).toBeChecked();
      await expect(page.getByText('Proposition : Phrase fausse.')).toBeVisible();
      await shot(page, `detail-retirer-${dev.name}`);
      await page.getByLabel('Garder tel quel (rejeter)').check();
      await expect(page.getByText(/Rien ne change/)).toBeVisible();
      await page.getByRole('button', { name: 'Rejeter le signalement' }).click();
      await expect(page.getByRole('heading', { name: 'Signalements' })).toBeVisible();
      expect(st.validated).toEqual(['rejete']);
      expect(st.applied).toBeNull(); // un rejet n'applique jamais rien
    });

    test('pas de proposition (modèle indisponible): le parent écrit lui-même', async ({ page }) => {
      await setup(page, { proposal: 'indispo' });
      await login(page, 'parent');
      await page.goto('/#/signalements/R1');
      await expect(page.getByText(/Pas de proposition pour le moment/)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Appliquer la correction' })).toBeDisabled(); // texte identique à l'ancien
      await page.getByLabel(/Nouvelle phrase/).fill(NEW);
      await expect(page.getByRole('button', { name: 'Appliquer la correction' })).toBeEnabled();
      await noOverflow(page);
      await shot(page, `sans-proposition-${dev.name}`);
    });

    test('élève: l’écran n’existe pas', async ({ page }) => {
      await fake.reset({ role: 'eleve' });
      await login(page, 'eleve');
      await page.goto('/#/signalements');
      await expect(page.getByRole('heading', { name: 'Signalements' })).toHaveCount(0);
    });
  });
}
