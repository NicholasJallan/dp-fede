// @ts-check
// Tablette de bord (10 pouces) : six palanquées suivies d'un coup d'œil, cibles
// utilisables doigts mouillés, écran maintenu allumé.

const { test, expect } = require('@playwright/test');
const { newState, mockBackend } = require('./local-fixtures.js');
const { busyDive } = require('./busy-dive.js');

const MIN_TARGET = 48;
const SIZES = { portrait: { width: 800, height: 1280 }, paysage: { width: 1280, height: 800 } };

let state;
test.beforeEach(async ({ context }) => {
  state = newState();
  state.dives = state.dives.map((d) => (d.status === 'in_progress' ? busyDive(d) : d));
  await mockBackend(context, state);
  await context.addInitScript(() => {
    const w = /** @type {any} */ (window);
    w.wakeLocks = 0;
    Object.defineProperty(navigator, 'wakeLock', {
      value: {
        request: async () => {
          w.wakeLocks += 1;
          return { release: async () => (w.wakeLocks -= 1) };
        },
      },
    });
  });
});

async function openLiveDive(page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Commencer' }).click();
  await page
    .getByRole('button', { name: /^Reprendre/ })
    .first()
    .click();
  await expect(page.locator('.cadran')).toHaveCount(6);
}

for (const [name, viewport] of Object.entries(SIZES)) {
  test(`${name} : les six palanquées et leurs boutons visibles sans défilement`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openLiveDive(page);
    const footTop = await page.locator('.footnav').evaluate((el) => el.getBoundingClientRect().top);
    for (const card of await page.locator('.cadran').all()) {
      const box = await card.boundingBox();
      expect(box && box.y + box.height).toBeLessThanOrEqual(footTop);
    }
    const targets = page.locator('.cadran button, .cadran input, .footnav button');
    for (const target of await targets.all()) {
      const size = await target.evaluate((el) => {
        const r = (el.closest('.unit-input') || el).getBoundingClientRect();
        return { w: r.width, h: r.height };
      });
      expect(size.h).toBeGreaterThanOrEqual(MIN_TARGET);
      expect(size.w).toBeGreaterThanOrEqual(MIN_TARGET);
    }
    // Rien ne dépasse d'une carte.
    const clipped = await page
      .locator('.cadran, .cadran .btn, .cadran-head')
      .evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1).length);
    expect(clipped).toBe(0);
  });
}

test('écran maintenu allumé pendant le suivi, libéré en le quittant', async ({ page }) => {
  await page.setViewportSize(SIZES.portrait);
  await openLiveDive(page);
  const locks = () => page.evaluate(() => /** @type {any} */ (window).wakeLocks);
  await expect.poll(locks).toBe(1);
  await page.getByRole('button', { name: 'Accueil' }).click();
  await expect.poll(locks).toBe(0);
});

test('une saisie de pression garde les autres palanquées en place', async ({ page }) => {
  await page.setViewportSize(SIZES.paysage);
  await openLiveDive(page);
  const field = page.getByLabel('Pression de sortie de Zoé PETIT (bar)');
  await field.fill('90');
  await expect(field).toHaveValue('90');
  await expect(page.getByLabel('Pression de sortie de Léa DURAND (bar)')).toHaveValue('70');
  await expect(page.locator('.cadran-id')).toHaveText(['P1', 'P2', 'P3', 'P4', 'P5', 'P6']);
});
