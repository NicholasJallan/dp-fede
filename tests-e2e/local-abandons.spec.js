// @ts-check
// « N'a pas plongé » après le premier départ : un plongeur revenu, puis une
// palanquée entière. La plongée simulée a P1 sortie, P2 à l'eau, P3 en surface.

const { test, expect } = require('@playwright/test');
const { newState, mockBackend } = require('./local-fixtures.js');

const LIVE = '33333333-3333-4333-8333-333333333333';

let state;
test.beforeEach(async ({ context, page }) => {
  state = newState();
  await mockBackend(context, state);
  await openLive(page);
});

const serverDive = () => state.dives.find((d) => d.client_uuid === LIVE);
const cadran = (page, n) => page.locator('.cadran').nth(n - 1);
const dialog = (page) => page.getByRole('dialog', { name: /N'a pas plongé/ });

async function openLive(page) {
  await page.goto('/');
  await page
    .getByRole('dialog', { name: /Bonjour/ })
    .getByRole('button', { name: 'Commencer' })
    .click();
  await page.getByRole('button', { name: /Reprendre le suivi/ }).click();
  await expect(cadran(page, 3)).toBeVisible();
}

async function wholePalanquee(page, n, motif) {
  await cadran(page, n)
    .getByRole('button', { name: /N'a pas plongé/ })
    .click();
  await dialog(page).getByRole('button', { name: 'Toute la palanquée' }).click();
  if (motif) await dialog(page).getByLabel(/Motif/).fill(motif);
  await dialog(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(cadran(page, n).locator('.cadran-state')).toContainText("N'a pas plongé");
}

test('un plongeur revient après le départ : noté, reste contrôlé, conservé après fermeture, annulable', async ({
  page,
}) => {
  await cadran(page, 2)
    .getByRole('button', { name: /N'a pas plongé/ })
    .click();
  await expect(dialog(page).getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
  await dialog(page).getByRole('checkbox').first().check();
  await expect(dialog(page)).toContainText("bien sortis de l'eau");
  await expect(dialog(page).getByRole('alert')).toContainText("n'est plus conforme");
  await expect(dialog(page).getByRole('alert')).toContainText("Rappelez les plongeurs encore à l'eau");
  await dialog(page).getByLabel(/Motif/).fill('Détendeur en débit continu');
  await dialog(page).getByRole('button', { name: 'Enregistrer' }).click();

  await expect(cadran(page, 2)).toContainText(/N'a pas plongé \(\d\d:\d\d\) : Détendeur en débit continu/);
  await expect(cadran(page, 2).getByRole('alert')).toContainText('non conforme');
  await expect(cadran(page, 2).getByRole('button', { name: 'SORTIE' })).toBeVisible();
  await expect.poll(() => Object.keys(serverDive().render_state.abandons || {})).toHaveLength(1);

  await page.reload();
  await openLive(page);
  await expect(cadran(page, 2)).toContainText('Détendeur en débit continu');
  await cadran(page, 2)
    .getByRole('button', { name: /N'a pas plongé/ })
    .click();
  await dialog(page).getByRole('checkbox').first().uncheck();
  await dialog(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(cadran(page, 2)).not.toContainText('Détendeur en débit continu');
  await expect.poll(() => Object.keys(serverDive().render_state.abandons)).toHaveLength(0);
});

test("palanquées entières qui renoncent, à l'eau ou en surface : l'archivage devient possible", async ({ page }) => {
  const archive = page.getByRole('button', { name: 'Archiver' });
  await expect(archive).toBeDisabled();
  await wholePalanquee(page, 2);
  await expect(cadran(page, 2).getByRole('button', { name: 'SORTIE' })).toHaveCount(0);
  await expect(archive).toBeDisabled();
  await wholePalanquee(page, 3, 'Houle');
  await expect(cadran(page, 3).getByRole('button', { name: 'ENTRÉE' })).toHaveCount(0);
  await expect(page.locator('.exec-summary')).toContainText("n'ont pas plongé");

  await page.getByRole('button', { name: 'Afficher la fiche complète (A4)' }).click();
  await expect(page.locator('#fiche-doc')).toContainText('non effectuée');
  await expect(page.locator('#fiche-doc')).toContainText(': Houle');

  await archive.click();
  await page.getByRole('button', { name: 'Figer et archiver' }).click();
  await expect.poll(() => serverDive().status, { timeout: 15_000 }).toBe('archived');
  expect(Object.values(serverDive().render_state.abandons).some((a) => a.motif === 'Houle')).toBe(true);
  await expect(page.getByText(/ayant pas plongé/)).toBeVisible();
});
