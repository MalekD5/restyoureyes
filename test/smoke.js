// Starts the real app and checks the break box on every monitor. Run: npm run smoke
// Pass the path of a packaged app to test that instead of the source.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { _electron } = require('playwright-core');

const packaged = process.argv[2];
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'restyoureyes-smoke-'));

async function run() {
  const app = await _electron.launch({
    executablePath: packaged || require('electron'),
    args: [
      ...(packaged ? [] : [path.join(__dirname, '..')]),
      `--user-data-dir=${userData}`,
      ...(process.env.NO_SANDBOX ? ['--no-sandbox'] : []),
    ],
  });
  const boxes = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()
    .filter((w) => w.webContents.getURL().includes('overlay'))
    .map((w) => ({ visible: w.isVisible(), onTop: w.isAlwaysOnTop(), bounds: w.getBounds() })));
  // On Linux, Chromium makes a window the size of the screen one pixel smaller.
  const covers = (box, display) => ['x', 'y', 'width', 'height']
    .every((side) => Math.abs(box[side] - display[side]) <= 1);

  const main = await app.firstWindow();
  // The timer starts before the window opens, so a slow computer can miss 19:59.
  await main.waitForFunction(() => /^19:/.test(document.getElementById('time').textContent));

  await main.click('#more');
  await main.waitForFunction(() => /^2[45]:/.test(document.getElementById('time').textContent));
  assert.match(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8'), /"intervalMinutes": 25/);

  await main.click('#toggle');
  const held = await main.textContent('#time');
  await sleep(1500);
  assert.equal(await main.textContent('#time'), held, 'the time must hold while paused');
  await main.click('#toggle');

  if (packaged && !(await main.isChecked('#autostart'))) {
    for (const wanted of [true, false]) {
      await main.click('#autostart');
      await sleep(700);
      assert.equal(await main.isChecked('#autostart'), wanted, `start at login must turn ${wanted ? 'on' : 'off'}`);
    }
  }

  await main.click('#break');
  const started = Date.now();
  await sleep(2500);
  const shown = await boxes();
  const displays = await app.evaluate(({ screen }) => screen.getAllDisplays().map((d) => d.bounds));
  assert.equal(shown.length, displays.length, 'there must be one box per monitor');
  assert.ok(displays.every((d) => shown.some((b) => covers(b.bounds, d))), 'every monitor must be covered');
  assert.ok(shown.every((b) => b.visible && b.onTop), 'every box must be visible and on top');

  await main.waitForFunction(() => document.body.className === 'working', null, { timeout: 25000 });
  const seconds = (Date.now() - started) / 1000;
  assert.ok(Math.abs(seconds - 20) < 1, `the break lasted ${seconds}s`);
  assert.equal((await boxes()).length, 0, 'the box must go away');

  await main.click('#break');
  await sleep(2000);
  const box = app.windows().filter((page) => page.url().includes('overlay')).at(-1);
  if (process.env.SCREENSHOT) await box.screenshot({ path: process.env.SCREENSHOT });
  await box.click('#skip');
  await main.waitForFunction(() => document.body.className === 'working');
  assert.equal((await boxes()).length, 0, 'Skip must close every box');

  assert.equal(fs.existsSync(path.join(userData, 'error.log')), false, 'no errors may be logged');
  await app.close();
  console.log(`Smoke test passed on ${displays.length} monitor(s). The break lasted ${seconds.toFixed(1)}s.`);
}

run().then(
  () => process.exit(0),
  (error) => { console.error(error); process.exit(1); },
);
