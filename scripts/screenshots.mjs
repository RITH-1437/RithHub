#!/usr/bin/env node
/**
 * npm run shots            → screenshot every Live project that has no thumbnail yet
 * npm run shots -- --all   → re-take all screenshots
 * npm run shots -- gokh    → only these project ids
 * npm run shots -- motion-lab --wait=30000   → wait longer for sites with an intro animation
 *
 * Uses your installed Chrome or Edge in headless mode (no npm packages needed).
 * Saves thumbnails/<id>.png (640x400, rendered from a 1280x800 viewport) and updates projects.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const DASH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(DASH, 'projects.json');
const THUMBS = path.join(DASH, 'thumbnails');
const args = process.argv.slice(2);
const ALL = args.includes('--all');
const only = args.filter((a) => !a.startsWith('--'));
// --wait=20000 gives slow sites (intro animations) more time before the shot; default 9s
const rawWait = args.find((a) => a.startsWith('--wait='))?.split('=')[1];
const parsedWait = rawWait !== undefined ? Number(rawWait) : 9000;
const WAIT = Number.isFinite(parsedWait) && parsedWait >= 0 ? parsedWait : 9000;

const BROWSERS = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);
const browser = BROWSERS.find((p) => fs.existsSync(p));
if (!browser) { console.error('No Chrome/Edge found. Set CHROME_PATH to your browser executable.'); process.exit(1); }

function isValidTargetUrl(target) {
  if (typeof target !== 'string' || !target || target.startsWith('-')) return false;
  try {
    const u = new URL(target);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function shoot(url, out) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rithhub-shot-'));
  return new Promise((resolve) => {
    execFile(browser, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio', '--no-first-run', '--no-default-browser-check',
      `--user-data-dir=${profile}`, '--window-size=1280,800', '--force-device-scale-factor=0.5',
      `--virtual-time-budget=${WAIT}`, `--screenshot=${out}`, url,
    ], { timeout: 60000 + WAIT }, (err) => {
      if (err) console.warn(`  ! browser error (${url}): ${err.message}`);
      try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* ignore cleanup error */ }
      resolve(fs.existsSync(out) && fs.statSync(out).size > 2000);
    });
  });
}

const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
fs.mkdirSync(THUMBS, { recursive: true });
const todo = data.projects.filter((p) => p.live && !p.hidden && (only.length ? only.includes(p.id) : ALL || !p.thumbnail));
console.log(`Using ${path.basename(browser)} — ${todo.length} screenshot(s)`);

for (const p of todo) {
  const target = p.shotUrl || p.live; // shotUrl: optional page to capture instead of live
  if (!isValidTargetUrl(target)) {
    console.log(`  ✘ ${p.name}  invalid URL: ${target}`);
    continue;
  }
  const rel = `thumbnails/${p.id}.png`;
  const out = path.join(DASH, rel);
  const tmpOut = `${out}.tmp.png`;
  const ok = await shoot(target, tmpOut);
  console.log(`  ${ok ? '✔' : '✘'} ${p.name}  ${target}`);
  if (ok) {
    fs.renameSync(tmpOut, out);
    p.thumbnail = rel;
  } else {
    fs.rmSync(tmpOut, { force: true }); // drop failed capture while preserving any existing thumbnail
  }
}
fs.writeFileSync(FILE, JSON.stringify(data, null, 2) + '\n');
console.log('✔ projects.json updated');
