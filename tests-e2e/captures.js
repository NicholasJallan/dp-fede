// Captures de contrôle (avant / après) aux trois tailles, plongée chargée de six
// palanquées. Construire dist/ d'abord ; aucun réseau, API simulée.
//
//   npm run build && node tests-e2e/captures.js <dossier>
//
// Horloge figée à 14 h ce jour, sans animation : deux versions de l'application
// se comparent octet par octet (`cmp`).

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { mock } = require('node:test');
const { chromium } = require('@playwright/test');
const { newState, mockBackend } = require('./local-fixtures.js');
const { busyDive } = require('./busy-dive.js');

const PORT = 8771;
const OUT = process.argv[2] || path.join(__dirname, '..', 'test-results', 'captures');
const SIZES = {
  'tablette-portrait': { width: 800, height: 1280, hasTouch: true },
  'tablette-paysage': { width: 1280, height: 800, hasTouch: true },
  telephone: { width: 390, height: 844, hasTouch: true },
  pc: { width: 1440, height: 900, hasTouch: false },
};

const FIXED_TIME = new Date();
FIXED_TIME.setHours(14, 0, 0, 0);
mock.timers.enable({ apis: ['Date'], now: FIXED_TIME });

async function shoot(page, size, name) {
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(OUT, `${name}-${size}.png`), animations: 'disabled', caret: 'hide' });
  const overflow = await page.evaluate(() => ({
    hauteur: document.documentElement.scrollHeight - window.innerHeight,
    largeur: document.documentElement.scrollWidth - window.innerWidth,
  }));
  process.stdout.write(`${name} ${size} : défilement ${overflow.hauteur} px, débord ${overflow.largeur} px\n`);
}

async function captureSize(browser, size) {
  const { width, height, hasTouch } = SIZES[size];
  const context = await browser.newContext({ viewport: { width, height }, hasTouch, serviceWorkers: 'block' });
  const state = newState();
  state.dives = state.dives.map((d) => (d.status === 'in_progress' ? busyDive(d) : d));
  await mockBackend(context, state);
  const page = await context.newPage();
  await page.clock.setFixedTime(FIXED_TIME);
  page.setDefaultTimeout(5000);
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.getByRole('button', { name: 'Commencer' }).click();
  await shoot(page, size, '1-accueil');
  await page
    .locator('.dive-row', { hasText: 'groupe technique' })
    .getByRole('button', { name: /Modifier|Ouvrir|Reprendre|Préparer/ })
    .first()
    .click();
  await shoot(page, size, '2-profil');
  await page.locator('.footnav-next').click();
  await shoot(page, size, '3-palanquees');
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.getByRole('button', { name: 'Commencer' }).click();
  await page
    .getByRole('button', { name: /^Reprendre/ })
    .first()
    .click();
  await page.locator('.cadran').first().waitFor();
  await shoot(page, size, '4-suivi');
  // Un plongeur de P4 revenu, puis toute la palanquée P5 qui renonce.
  const renounce = (n) => page.locator('.cadran').nth(n).getByRole('button', { name: "N'a pas plongé" }).click();
  await renounce(3);
  await page.getByRole('dialog').getByRole('checkbox').first().check();
  await shoot(page, size, '5-renoncement');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await renounce(4);
  await page.getByRole('button', { name: 'Toute la palanquée' }).click();
  await page.getByLabel(/Motif/).fill('Houle');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await shoot(page, size, '6-suivi-renoncements');
  await context.close();
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const dist = path.join(__dirname, '..', 'dist');
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', dist], {
    stdio: 'ignore',
  });
  const browser = await chromium.launch();
  try {
    await new Promise((r) => setTimeout(r, 600));
    const results = await Promise.allSettled(Object.keys(SIZES).map((s) => captureSize(browser, s)));
    for (const r of results) if (r.status === 'rejected') process.stderr.write(`${r.reason}\n`);
    process.exitCode = results.some((r) => r.status === 'rejected') ? 1 : 0;
  } finally {
    await browser.close();
    server.kill();
  }
}

main();
