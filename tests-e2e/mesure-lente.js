// Mesure sur processeur ralenti (×6, tablette modeste) : démarrage, ouverture du
// suivi et saisie d'une pression, six palanquées. Construire dist/ d'abord.
//
//   npm run build && node tests-e2e/mesure-lente.js

const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('@playwright/test');
const { newState, mockBackend } = require('./local-fixtures.js');
const { busyDive } = require('./busy-dive.js');

const PORT = 8772;
const SLOWDOWN = 6;
const IDLE_MS = 5000;

const blockingTime = (page) =>
  page.evaluate(() => window.longTasks.splice(0).reduce((n, t) => n + Math.max(0, t - 50), 0));

async function measure(browser) {
  const context = await browser.newContext({ viewport: { width: 800, height: 1280 }, serviceWorkers: 'block' });
  const state = newState();
  state.dives = state.dives.map((d) => (d.status === 'in_progress' ? busyDive(d) : d));
  await mockBackend(context, state);
  await context.addInitScript(() => {
    window.longTasks = [];
    new PerformanceObserver((list) => list.getEntries().forEach((e) => window.longTasks.push(e.duration))).observe({
      type: 'longtask',
    });
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWDOWN });
  const timed = async (name, fn) => {
    const t = Date.now();
    await fn();
    const ms = Date.now() - t;
    process.stdout.write(`${name} : ${ms} ms, blocage ${Math.round(await blockingTime(page))} ms\n`);
  };
  const begin = page.getByRole('button', { name: 'Commencer' });
  await timed('démarrage', async () => {
    await page.goto(`http://127.0.0.1:${PORT}/`);
    await begin.waitFor();
  });
  await begin.click();
  await timed('ouverture du suivi', async () => {
    await page
      .getByRole('button', { name: /^Reprendre/ })
      .first()
      .click();
    await page.locator('.cadran').nth(5).waitFor();
  });
  await page.waitForTimeout(4000);
  await blockingTime(page);
  await timed('saisie de 3 chiffres', () =>
    page
      .getByLabel(/^Pression de sortie/)
      .first()
      .pressSequentially('120'),
  );
  await cdp.send('Performance.enable');
  const scriptTime = async () =>
    (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
  const before = await scriptTime();
  await page.waitForTimeout(IDLE_MS);
  const load = ((await scriptTime()) - before) / (IDLE_MS / 1000);
  process.stdout.write(`chronomètres au repos : processeur occupé ${(load * 100).toFixed(1)} %\n`);
  await context.close();
}

async function main() {
  const dist = path.join(__dirname, '..', 'dist');
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', dist], {
    stdio: 'ignore',
  });
  const browser = await chromium.launch();
  try {
    await new Promise((r) => setTimeout(r, 600));
    await measure(browser);
  } finally {
    await browser.close();
    server.kill();
  }
}

main().catch((err) => {
  process.stderr.write(`${err}\n`);
  process.exitCode = 1;
});
