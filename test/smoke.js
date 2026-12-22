// Runs the real app on Windows and checks the break box on every monitor.
// Build it first, then: npm run smoke
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { chromium } = require('playwright-core');

const PORT = 9333;
const program = process.argv[2] || path.join(__dirname, '../src-tauri/target/release/restyoureyes.exe');

async function connect() {
  for (let attempt = 0; attempt < 40; attempt++) {
    await sleep(500);
    try {
      return await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
    } catch {}
  }
  throw new Error('The app did not open. Is another copy of it already running?');
}

async function run(app) {
  const browser = await connect();
  const pages = () => browser.contexts().flatMap((context) => context.pages());
  const boxes = () => pages().filter((page) => page.url().endsWith('overlay.html'));
  let main;
  for (let attempt = 0; attempt < 20 && !main; attempt++) {
    main = pages().find((page) => page.url().endsWith('main.html'));
    await sleep(250);
  }
  assert.ok(main, `the window must open, but found: ${pages().map((page) => page.url())}`);
  const time = () => main.textContent('#time');
  const phase = (name, timeout = 5000) =>
    main.waitForFunction((wanted) => document.body.className === wanted, name, { timeout });
  await phase('working');

  // Settings. The value in use is put back afterwards.
  const minutes = Number(await main.inputValue('#minutes'));
  await main.click('#more');
  await main.waitForFunction((n) => document.getElementById('minutes').value === String(n), minutes + 5);
  await main.fill('#minutes', '');
  await main.press('#minutes', 'Tab');
  await sleep(300);
  assert.equal(await main.inputValue('#minutes'), String(minutes + 5), 'an empty field must change nothing');
  await main.fill('#minutes', String(minutes));
  await main.press('#minutes', 'Enter');
  await sleep(300);
  assert.equal(await main.inputValue('#minutes'), String(minutes));

  // Start at login, only if it is off, so a real setting is never disturbed.
  if (!(await main.isChecked('#autostart')) && (await main.isEnabled('#autostart'))) {
    for (const wanted of [true, false]) {
      await main.click('#autostart');
      await sleep(700);
      assert.equal(await main.isChecked('#autostart'), wanted, `start at login must turn ${wanted ? 'on' : 'off'}`);
    }
  }

  await main.click('#toggle');
  await phase('paused');
  const held = await time();
  await sleep(1500);
  assert.equal(await time(), held, 'the time must hold while paused');
  await main.click('#toggle');
  await phase('working');

  // A whole break.
  await main.click('#break');
  await phase('break');
  const started = Date.now();
  await sleep(3000);
  const shown = await Promise.all(boxes().map((page) => page.evaluate(() => ({
    place: `${screenX},${screenY}`,
    covers: Math.abs(innerWidth - screen.width) <= 1 && Math.abs(innerHeight - screen.height) <= 1,
    seconds: document.getElementById('seconds').textContent,
  }))));
  assert.ok(shown.length > 0, 'there must be a box');
  assert.equal(new Set(shown.map((box) => box.place)).size, shown.length, 'each monitor must have its own box');
  assert.ok(shown.every((box) => box.covers), `every box must cover its monitor: ${JSON.stringify(shown)}`);
  assert.equal(new Set(shown.map((box) => box.seconds)).size, 1, 'every box must show the same time');
  await phase('working', 25000);
  const seconds = (Date.now() - started) / 1000;
  assert.ok(Math.abs(seconds - 20) < 0.5, `the break lasted ${seconds}s`);
  await sleep(500);
  assert.equal(boxes().length, 0, 'the boxes must go away');

  // A skipped break.
  await main.click('#break');
  await phase('break');
  await sleep(2500);
  await boxes().at(-1).click('#skip');
  await phase('working');
  await sleep(500);
  assert.equal(boxes().length, 0, 'Skip must close every box');

  await main.click('#quit').catch(() => {});
  await sleep(1500);
  assert.notEqual(app.exitCode, null, 'Quit must end the app');
  console.log(`Smoke test passed on ${shown.length} monitor(s). The break lasted ${seconds.toFixed(1)}s.`);
}

if (process.platform !== 'win32') {
  console.log('Skipped: the smoke test needs WebView2, which only Windows has.');
  process.exit(0);
}
const app = spawn(program, [], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
});
app.on('exit', (code, signal) => console.log(`The app exited: ${code ?? signal}`));
run(app).then(
  () => process.exit(0),
  (error) => { console.error(error); app.kill(); process.exit(1); },
);
