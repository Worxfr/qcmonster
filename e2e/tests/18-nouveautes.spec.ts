import { expect, test } from '@playwright/test';
import { fake, login } from '../support/app';

// Notes de version: la version est dans le profil et la page « Nouveautes » est lisible, avec ou sans connexion.
test.describe('Nouveautés', () => {
  test("l'élève voit la version dans son profil et ouvre la page", async ({ page }) => {
    await fake.reset();
    await login(page, 'eleve');
    await page.goto('/#/profil');
    await expect(page.getByText(/Version \d+\.\d+\.\d+ ·/)).toBeVisible();
    await page.getByRole('link', { name: 'Nouveautés' }).click();
    await expect(page.getByRole('heading', { name: 'Nouveautés', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Pour toi' }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Pour les parents' }).first()).toBeVisible();
    // Aucun debordement horizontal, y compris a 320 px.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('la page se lit sans connexion', async ({ page }) => {
    await page.goto('/#/nouveautes');
    await expect(page.getByRole('heading', { name: 'Nouveautés', level: 1 })).toBeVisible();
  });

  test('le fichier de notes est servi en JSON par le site', async ({ page }) => {
    const r = await page.request.get('/release-notes.json');
    expect(r.headers()['content-type']).toMatch(/json/);
    expect((await r.json()).releases[0].version).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
