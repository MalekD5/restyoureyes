const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_MINUTES = 20;
const MIN_MINUTES = 1;
const MAX_MINUTES = 240;

/** Returns a usable number of minutes, whatever was typed or found on disk. */
function cleanMinutes(value, fallback = DEFAULT_MINUTES) {
  const minutes = Math.round(Number(value));
  if (value === null || value === '' || !Number.isFinite(minutes)) return fallback;
  return Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, minutes));
}

/** A missing or damaged file gives the defaults. */
function loadSettings(file) {
  let saved = null;
  try {
    saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {}
  return { intervalMinutes: cleanMinutes(saved?.intervalMinutes) };
}

/** Writes a copy and swaps it in, so a crash cannot leave a half-written file. */
function saveSettings(file, settings) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(settings, null, 2));
  fs.renameSync(temporary, file);
}

module.exports = { cleanMinutes, loadSettings, saveSettings, MIN_MINUTES, MAX_MINUTES };
