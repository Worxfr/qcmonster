import { expect, test } from '@playwright/test';
import { fake, login } from '../support/app';
import { isMock } from '../support/env';

// Support (contrat 1.13.0): un echec serveur montre un code et un identifiant, et « Signaler un probleme » envoie un contexte minimal.
test.describe('Signaler un problème', () => {
  test.skip(!isMock, 'mode mock seulement (l\'echec du profil est provoque dans l\'API factice)');

  test("le profil en panne montre un code, un identifiant court et permet de signaler", async ({ page }) => {
    await fake.reset();
    await login(page, 'eleve');
    await fake.fail('me');
    await page.reload();
    await expect(page.getByRole('alert').first()).toContainText('ce n\'est pas ta faute');
    await expect(page.getByText('QCM-SRV-01 · mockreq1')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Se déconnecter' })).toBeVisible();

    await page.getByRole('button', { name: 'Signaler un problème' }).click();
    await expect(page.getByRole('dialog', { name: 'Signaler un problème' })).toBeVisible();
    // PC: le voile couvre toute la fenetre et la feuille est centree (portail dans body).
    const vp = page.viewportSize()!;
    const veil = (await page.locator('.sheet-back').boundingBox())!;
    expect([veil.x, veil.y, Math.round(veil.width), Math.round(veil.height)]).toEqual([0, 0, vp.width, vp.height]);
    const sheet = (await page.locator('.sheet').boundingBox())!;
    expect(Math.abs(sheet.x + sheet.width / 2 - vp.width / 2)).toBeLessThan(2);
    await page.getByLabel(/Dis-nous ce qui s'est passé/).fill('Écran vide au démarrage');
    await page.getByRole('button', { name: 'Envoyer' }).click();
    await expect(page.getByText('r-test01')).toBeVisible();

    const { items } = await (await fetch('http://127.0.0.1:4012/__test/bugreports')).json() as { items: Record<string, unknown>[] };
    expect(items).toHaveLength(1);
    expect(Object.keys(items[0]).sort()).toEqual(['appVersion', 'at', 'browser', 'comment', 'errorCode', 'requestId', 'screen', 'status']);
    expect(items[0]).toMatchObject({ errorCode: 'QCM-SRV-01', status: 500, requestId: 'MockReq12345=', comment: 'Écran vide au démarrage' });
    await page.getByRole('button', { name: 'Fermer' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test("depuis le profil, sans erreur: le bouton existe et l'envoi marche sans code d'erreur", async ({ page }) => {
    await fake.reset();
    await login(page, 'eleve');
    await page.goto('/#/profil');
    await page.getByRole('button', { name: /Signale-le/ }).click();
    await page.getByRole('button', { name: 'Envoyer' }).click();
    await expect(page.getByText('r-test01')).toBeVisible();
    const { items } = await (await fetch('http://127.0.0.1:4012/__test/bugreports')).json() as { items: Record<string, unknown>[] };
    expect(items[0]).not.toHaveProperty('errorCode');
    expect(items[0]).toMatchObject({ screen: '/profil' });
  });
});
