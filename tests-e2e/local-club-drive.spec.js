// @ts-check
// Google Drive du club : liaison par le responsable, dépôt suivi à l'écran,
// accès retiré signalé. Backend et fenêtre Google simulés.

const { test, expect } = require('@playwright/test');
const { newState, mockBackend } = require('./local-fixtures.js');

let state;
test.beforeEach(async ({ context }) => {
  state = newState();
  await mockBackend(context, state);
  await context.addInitScript(() => {
    window.google = {
      accounts: {
        id: { initialize() {}, renderButton() {}, prompt() {}, disableAutoSelect() {}, cancel() {} },
        oauth2: {
          initCodeClient: (cfg) => ({
            requestCode: () => cfg.callback({ code: `code-${cfg.scope.split('/').pop()}` }),
          }),
          initTokenClient: () => {
            throw new Error('copie personnelle demandée');
          },
        },
      },
    };
  });
});

async function open(page) {
  await page.goto('/');
  await page
    .getByRole('dialog', { name: /Bonjour/ })
    .getByRole('button', { name: 'Commencer' })
    .click();
}

test('le responsable relie le Drive, puis le délie', async ({ page }) => {
  await open(page);
  await page.locator('.topbar').getByRole('button', { name: /Club/ }).first().click();
  await page.getByRole('button', { name: 'Relier un Google Drive' }).click();
  await expect(page.getByText('Relié au compte club@example.org')).toBeVisible();
  expect(state.drive.code).toBe('code-drive.file');
  await page.getByRole('button', { name: 'Délier' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Délier' }).click();
  await expect(page.getByRole('button', { name: 'Relier un Google Drive' })).toBeVisible();
});

test('plongée archivée : dépôt par le serveur suivi à l’écran, sans copie personnelle', async ({ page }) => {
  state.drive = { ...state.drive, linked: true, status: 'linked' };
  await open(page);
  await page
    .locator('.dive-row', { hasText: 'Lac de Test' })
    .filter({ has: page.getByRole('button', { name: /Démarrer/ }) })
    .getByRole('button', { name: /Démarrer/ })
    .click();
  await page.getByRole('checkbox', { name: /Décision finale du DP/ }).click();
  await page.locator('.footnav-next').click();
  await page.locator('.footnav-next').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Figer et archiver' }).click();
  await expect(page.getByText('Plongée archivée, confirmée par le serveur')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Copie dans Google Drive' })).toBeHidden();
  await expect(page.getByText('Fiche et check-list déposées, contenu vérifié.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('link', { name: 'Ouvrir la fiche' })).toHaveAttribute('href', /drive\.google\.com/);
});

test('accès retiré chez Google : le responsable est prévenu dès l’accueil', async ({ page }) => {
  state.drive = { ...state.drive, linked: true, status: 'error', error: 'Accès Google retiré ou expiré', pending: 1 };
  await open(page);
  await expect(page.getByText('Google Drive du club à relier de nouveau')).toBeVisible();
  await page.getByRole('button', { name: 'Ouvrir le club' }).click();
  await page.getByRole('button', { name: 'Relier de nouveau' }).click();
  await expect(page.getByText("Google n'autorise plus le dépôt")).toBeHidden();
});
