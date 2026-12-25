// @ts-check
// Une fiche de sécurité commencée ne se perd jamais — dans un vrai navigateur
// (IndexedDB réelle), backend simulé (tests-e2e/local-fixtures.js).

const { test, expect } = require('@playwright/test');
const { newState, mockBackend } = require('./local-fixtures.js');

const LIVE = '33333333-3333-4333-8333-333333333333';

let state;
test.beforeEach(async ({ context }) => {
  state = newState();
  await mockBackend(context, state);
});

const serverDive = () => state.dives.find((d) => d.client_uuid === LIVE);
const cadran3 = (page) => page.locator('.cadran').nth(2);

async function openHome(page) {
  await page.goto('/');
  await closeSplash(page);
}

async function closeSplash(page) {
  await page
    .getByRole('dialog', { name: /Bonjour/ })
    .getByRole('button', { name: 'Commencer' })
    .click();
}

async function resumeLive(page) {
  await page.getByRole('button', { name: /Reprendre le suivi/ }).click();
  await expect(cadran3(page)).toBeVisible();
}

test('mise à l’eau hors ligne, application fermée aussitôt : rien n’est perdu, puis tout est envoyé', async ({
  page,
}) => {
  await openHome(page);
  await resumeLive(page);
  state.offline = true;
  await cadran3(page).getByRole('button', { name: 'ENTRÉE' }).click();
  await expect(cadran3(page).locator('.cadran-state')).toContainText("À l'eau");
  await page.waitForTimeout(100); // bien avant l'auto-save différé (500 ms)
  await page.reload();

  await closeSplash(page);
  await resumeLive(page);
  await expect(cadran3(page).locator('.cadran-state')).toContainText("À l'eau");
  expect(serverDive().render_state.heuresDebut.p3).toBeUndefined();

  state.offline = false;
  await page.reload();
  await expect.poll(() => serverDive().render_state.heuresDebut.p3, { timeout: 15_000 }).toBeTruthy();
});

test('déconnexion hors ligne : fiche protégée, puis rendue au même compte', async ({ page }) => {
  await openHome(page);
  await resumeLive(page);
  state.offline = true;
  await cadran3(page).getByRole('button', { name: 'ENTRÉE' }).click();
  await expect(page.locator('.sync-pill .count')).toBeVisible();

  await page.getByRole('button', { name: /déconn/i }).click();
  const confirm = page.getByRole('dialog', { name: 'Actions non envoyées' });
  await expect(confirm).toContainText('reste protégée');
  await confirm.getByRole('button', { name: 'Effacer et se déconnecter' }).click();
  await expect(page.getByText('Une fiche de sécurité commencée est à envoyer')).toBeVisible();

  state.offline = false; // même compte reconnecté
  await page.reload();
  await expect.poll(() => serverDive().render_state.heuresDebut.p3, { timeout: 15_000 }).toBeTruthy();
});

test.describe('deux appareils sur la même plongée', () => {
  async function provokeConflict(page) {
    await openHome(page);
    await resumeLive(page);
    const dive = serverDive();
    Object.assign(dive, {
      revision: 7,
      revision_device: 'autre-tablette',
      render_state: { ...dive.render_state, pressions: { ...dive.render_state.pressions, 'p1-d-gp': '95' } },
    });
    await cadran3(page).getByRole('button', { name: 'ENTRÉE' }).click();
    await expect(page.getByText('Plongée modifiée aussi sur un autre appareil')).toBeVisible();
    expect(serverDive().render_state.heuresDebut.p3).toBeUndefined();
  }

  test('garder ma version', async ({ page }) => {
    await provokeConflict(page);
    await page.getByRole('button', { name: 'Garder ma version' }).click();
    await expect.poll(() => serverDive().render_state.heuresDebut.p3).toBeTruthy();
    await expect(page.getByText('Plongée modifiée aussi sur un autre appareil')).toBeHidden();
  });

  test("prendre l'autre version : l'écran ouvert est rechargé", async ({ page }) => {
    await provokeConflict(page);
    await page.getByRole('button', { name: "Prendre l'autre version" }).click();
    await expect(cadran3(page).getByRole('button', { name: 'ENTRÉE' })).toBeVisible();
    await expect(page.locator('.cadran').first().locator('input').first()).toHaveValue('95');
    expect(serverDive().render_state.heuresDebut.p3).toBeUndefined();
  });
});
