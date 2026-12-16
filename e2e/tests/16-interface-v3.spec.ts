import { expect, test } from '@playwright/test';
import { fake, login } from '../support/app';
import { isMock } from '../support/env';
import { sendPhotos, waitForReview } from '../support/flows';

// Design v3: deux protections qui n'existaient pas (relecture independante de la PR #144, mutations M2, M3 et M4).
// Mode mock seulement (API simulee).

test.describe('Interface v3', () => {
  test.skip(!isMock, 'Mode mock seulement');

  test('relecture à 1280 px: la barre « C\'est bon » est en bas de l\'écran, à côté du menu et sans le recouvrir', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await fake.reset();
    await login(page, 'eleve');
    await sendPhotos(page, 2);
    await waitForReview(page);
    const bar = page.locator('.cf-actions');
    await expect(bar).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    const box = await bar.boundingBox();
    const menu = await page.locator('nav.tabs').boundingBox();
    expect(box && menu, 'barre ou menu absents').toBeTruthy();
    // collée au bas de la fenêtre (marge de 8 px), pas posée en haut ni au milieu
    expect(box!.y + box!.height, `bas de la barre à ${box!.y + box!.height} px sur 800`).toBeGreaterThanOrEqual(800 - 8);
    expect(box!.y, `haut de la barre à ${box!.y} px`).toBeGreaterThan(500);
    // et elle ne passe pas sous le menu de gauche
    expect(box!.x).toBeGreaterThanOrEqual(menu!.x + menu!.width - 1);
  });

  test('quiz: la mascotte montre l\'expression de la réponse (content après une bonne réponse, triste après une erreur)', async ({ page }) => {
    await fake.reset();
    const { docs } = await fake.seed({ docs: [{ title: 'Fiche A', questions: 6 }] });
    await login(page, 'eleve');
    await page.goto(`/#/quiz/${docs[0]}?size=5`);
    const mascot = page.locator('.q-ask img');
    await expect(page.getByRole('heading', { name: /Question 1 sur/ })).toBeVisible();
    await expect(mascot).toHaveAttribute('alt', /calme/);
    await page.getByRole('button', { name: /^Bonne \d+$/ }).click();
    await expect(page.getByText('Bravo !')).toBeVisible();
    await expect(mascot).toHaveAttribute('alt', /content/);
    const happy = await mascot.getAttribute('src');
    expect(happy, 'image « content »: l\'image du stade, sans suffixe d\'expression').toMatch(/stage-\d\.webp/);
    await page.getByRole('button', { name: /Suivant/ }).click();
    // la question suivante est un texte à trous (mock): une mauvaise réponse
    await page.getByLabel('Ta réponse').fill('x');
    await page.getByRole('button', { name: 'Valider' }).click();
    await expect(page.getByText('Pas tout à fait.')).toBeVisible();
    await expect(mascot).toHaveAttribute('alt', /triste/);
    const sad = await mascot.getAttribute('src');
    expect(sad, 'image « triste »: une image d\'expression').toMatch(/triste/);
    expect(sad).not.toBe(happy);
  });
});
