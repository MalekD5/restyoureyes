const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { cleanMinutes, loadSettings, saveSettings } = require('../src/settings');
const { desktopEntry } = require('../src/desktop-entry');

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'restyoureyes-'));
test.after(() => fs.rmSync(folder, { recursive: true }));

test('minutes are always a whole number from 1 to 240', () => {
  assert.equal(cleanMinutes('45'), 45);
  assert.equal(cleanMinutes(22.4), 22);
  assert.equal(cleanMinutes(0), 1);
  assert.equal(cleanMinutes(-5), 1);
  assert.equal(cleanMinutes(99999), 240);
  for (const bad of ['', 'abc', null, undefined, NaN, Infinity, {}]) assert.equal(cleanMinutes(bad, 30), 30);
});

test('settings survive a save and load', () => {
  const file = path.join(folder, 'deep', 'settings.json');
  saveSettings(file, { intervalMinutes: 35 });
  assert.deepEqual(loadSettings(file), { intervalMinutes: 35 });
});

test('a missing or damaged file gives the defaults', () => {
  const file = path.join(folder, 'damaged.json');
  assert.deepEqual(loadSettings(file), { intervalMinutes: 20 });
  for (const text of ['', '{"interv', 'null', '[]', '{"intervalMinutes":"soon"}']) {
    fs.writeFileSync(file, text);
    assert.deepEqual(loadSettings(file), { intervalMinutes: 20 });
  }
});

test('the Linux autostart entry quotes unusual paths', () => {
  const entry = desktopEntry('/home/me/My Apps/50% $off.AppImage', ['--hidden']);
  assert.match(entry, /^Exec="\/home\/me\/My Apps\/50%% \\\$off\.AppImage" --hidden$/m);
});
