#!/usr/bin/env node
/**
 * npm run sync
 *
 * Re-scans the RithHub folder and updates projects.json.
 *
 * - Finds projects: every top-level folder that is a git repo or has project files.
 *   Wrapper folders (no git, no project files) are searched one level deeper.
 * - Detects type + tech stack from package.json, composer.json, pom.xml, pubspec.yaml, *.csproj, *.py, index.html.
 * - Reads the GitHub remote, asks the GitHub API for visibility/homepage/Pages, and checks which live URL responds.
 * - Keeps your hand edits: name, description and thumbnail are only filled when empty,
 *   and any field listed in a project's "pinned" array is never touched. "hidden" and "order" are always kept.
 *
 * Flags:  --offline  skip all network calls (GitHub API + live checks)
 *         --dry      print the result, don't write projects.json
 * Env:    GITHUB_TOKEN (optional) raises the GitHub API rate limit; falls back to `gh auth token` if gh is installed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DASH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = readJSON(path.join(DASH, 'sync.config.json')) ?? {};
const ROOT = path.resolve(DASH, CONFIG.root ?? '..');
const USER = CONFIG.githubUser ?? 'RITH-1437';
const IGNORE = new Set(CONFIG.ignore ?? []);
const OUT = path.join(DASH, 'projects.json');
const OFFLINE = process.argv.includes('--offline');
const DRY = process.argv.includes('--dry');
const SKIP_DIRS = new Set(['node_modules', 'vendor', '.git', 'dist', 'build', '.next', 'target', 'out', '.venv', 'venv', '__pycache__', '.dart_tool']);
const ACRONYMS = { ai: 'AI', api: 'API', ui: 'UI', ux: 'UX', kh: 'KH', js: 'JS', css: 'CSS', html: 'HTML' };

// ---------- helpers ----------
function readJSON(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }
function readText(file) { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } }
function exists(p) { try { fs.accessSync(p); return true; } catch { return false; } }
function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch { return false; } }
function ls(dir) { try { return fs.readdirSync(dir); } catch { return []; } }
function git(dir, ...args) {
  try { return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 30000 }).trim(); }
  catch { return null; }
}
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
function prettyName(s) {
  if (/[A-Z]/.test(s) && !/[-_]/.test(s)) return s; // already cased, e.g. GoKH, NotesApp
  return s.split(/[-_\s]+/).filter(Boolean).map((w) => ACRONYMS[w.toLowerCase()] ?? w[0].toUpperCase() + w.slice(1)).join(' ');
}

/** Files up to `depth` levels deep, skipping heavy folders. */
function findFiles(dir, depth, test, acc = []) {
  for (const name of ls(dir)) {
    if (name.startsWith('.') && name !== '.github') continue;
    const p = path.join(dir, name);
    if (isDir(p)) { if (depth > 0 && !SKIP_DIRS.has(name)) findFiles(p, depth - 1, test, acc); }
    else if (test(name, p)) acc.push(p);
  }
  return acc;
}

const PROJECT_MARKERS = ['package.json', 'composer.json', 'pom.xml', 'pubspec.yaml', 'requirements.txt', 'pyproject.toml', 'index.html'];
function isProject(dir) {
  if (exists(path.join(dir, '.git'))) return true;
  const names = ls(dir);
  return names.some((n) => PROJECT_MARKERS.includes(n) || n.endsWith('.sln') || n.endsWith('.py'));
}

// ---------- discovery ----------
function discover() {
  const found = [];
  for (const name of ls(ROOT).sort((a, b) => a.localeCompare(b))) {
    const dir = path.join(ROOT, name);
    if (!isDir(dir) || name.startsWith('.') || name.startsWith('_') || IGNORE.has(name)) continue;
    if (isProject(dir)) { found.push(dir); continue; }
    for (const sub of ls(dir)) { // wrapper folder like anime-verse/
      const sdir = path.join(dir, sub);
      const rel = `${name}/${sub}`;
      if (isDir(sdir) && !sub.startsWith('.') && !sub.startsWith('_') && !IGNORE.has(rel) && isProject(sdir)) found.push(sdir);
    }
  }
  return found;
}

// ---------- detection ----------
function detect(dir) {
  const tech = new Set();
  const pkgs = findFiles(dir, 3, (n) => n === 'package.json').map(readJSON).filter(Boolean);
  const deps = new Set(pkgs.flatMap((p) => Object.keys({ ...p.dependencies, ...p.devDependencies })));
  const has = (d) => deps.has(d);

  const composer = findFiles(dir, 3, (n) => n === 'composer.json').map(readJSON).filter(Boolean);
  const poms = findFiles(dir, 3, (n) => n === 'pom.xml').map(readText);
  const pubspec = exists(path.join(dir, 'pubspec.yaml'));
  const csproj = findFiles(dir, 4, (n) => n.endsWith('.csproj')).length > 0;
  const pyFiles = findFiles(dir, 3, (n) => n.endsWith('.py'));
  const pyProject = findFiles(dir, 2, (n) => ['requirements.txt', 'pyproject.toml', 'Pipfile'].includes(n)).length > 0;
  const htmlTop = exists(path.join(dir, 'index.html')) || ls(dir).some((n) => isDir(path.join(dir, n)) && !SKIP_DIRS.has(n) && exists(path.join(dir, n, 'index.html')));

  // backend
  const laravel = composer.some((c) => c.require?.['laravel/framework']);
  if (laravel) tech.add('Laravel');
  if (composer.length) tech.add('PHP');
  if (!composer.length && findFiles(dir, 2, (n) => n.endsWith('.php')).length) tech.add('PHP');
  if (poms.some((p) => p.includes('spring-boot'))) tech.add('Spring Boot');
  if (poms.length) tech.add('Java');
  if (csproj) { tech.add('.NET'); tech.add('C#'); }
  if (pubspec) { tech.add('Flutter'); tech.add('Dart'); }
  // Python counts only when it's a real Python project, not helper scripts inside a web project.
  if (pyProject || (pyFiles.length && !pkgs.length && !composer.length && !pubspec && !htmlTop)) tech.add('Python');

  // frontend
  if (has('next')) tech.add('Next.js');
  if (has('react')) tech.add('React');
  if (has('vue')) tech.add('Vue');
  if (has('svelte')) tech.add('Svelte');
  if (has('vite')) tech.add('Vite');
  if (has('three')) tech.add('Three.js');
  if (has('gsap')) tech.add('GSAP');
  if (has('framer-motion')) tech.add('Framer Motion');
  if (has('tailwindcss')) tech.add('Tailwind');
  if (has('typescript')) tech.add('TypeScript');
  const readmeFile = ls(dir).find((n) => /^readme(\.md)?$/i.test(n));
  if (has('chess.js') || (readmeFile && readText(path.join(dir, readmeFile)).includes('chess.js'))) tech.add('chess.js');

  const hasDocker = exists(path.join(dir, 'Dockerfile')) || exists(path.join(dir, 'docker-compose.yml')) || exists(path.join(dir, 'docker'));
  if (hasDocker) tech.add('Docker');
  if (tech.size === 0 || (htmlTop && !has('vite') && !has('next') && !composer.length)) {
    ['HTML', 'CSS', 'JavaScript'].forEach((t) => tech.add(t));
  }

  // type
  const backend = laravel || tech.has('PHP') || tech.has('Spring Boot') || tech.has('.NET');
  const frontend = ['React', 'Vue', 'Svelte', 'Next.js', 'Vite'].some((t) => tech.has(t));
  const base = path.basename(dir);
  let type;
  if (base.toLowerCase() === USER.toLowerCase()) type = 'Profile';
  else if (/bot/i.test(base) || has('telegraf') || has('grammy')) type = 'Bot';
  else if (pubspec) type = 'Mobile';
  else if (backend && (frontend || laravel || (tech.has('PHP') && !composer.length))) type = 'Full-stack';
  else if (backend) type = 'Backend';
  else if (frontend) type = 'Frontend';
  else if (tech.has('Python') && !htmlTop) type = 'Python';
  else type = 'Static';

  const order = ['Next.js', 'React', 'Vue', 'Svelte', 'Flutter', 'Laravel', 'Spring Boot', '.NET', 'Three.js', 'GSAP', 'Framer Motion', 'TypeScript', 'Tailwind', 'Vite', 'PHP', 'Java', 'C#', 'Dart', 'Python', 'chess.js', 'HTML', 'CSS', 'JavaScript', 'Docker'];
  return { type, tech: [...tech].sort((a, b) => order.indexOf(a) - order.indexOf(b)), pkgs };
}

function readmeInfo(dir) {
  const file = ls(dir).find((n) => /^readme(\.md)?$/i.test(n));
  const text = file ? readText(path.join(dir, file)) : '';
  let description = '';
  let inCode = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('```')) { inCode = !inCode; continue; }
    if (inCode || !line || /^(#|<|!\[|\[!\[|>|\||-{3,}|[-*] |\d+\. )/.test(line)) continue;
    if (/bootstrapped with|create-next-app|^todo[\s:]|:$/i.test(line)) continue;
    const clean = line.replace(/\*\*|__|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    if (clean.length >= 30) { description = clean; break; }
  }
  const urls = [...text.matchAll(/https?:\/\/[a-z0-9.-]+\.(?:vercel\.app|netlify\.app|github\.io|pages\.dev|onrender\.com|railway\.app|fly\.dev)[^\s)\]"'`<>]*/gi)]
    .map((m) => m[0].replace(/[.,]+$/, ''))
    .filter((u) => !/your-|example|capsule-render|github-stats|readme-typing|shields\.io|\/api[/?]/i.test(u));
  return { description, urls: [...new Set(urls)] };
}

function shorten(s, max = 170) {
  if (!s || s.length <= max) return s ?? '';
  return s.slice(0, s.lastIndexOf(' ', max)).replace(/[,;:\s]+$/, '') + '…';
}

function gitInfo(dir) {
  if (!exists(path.join(dir, '.git'))) return null;
  const remote = git(dir, 'remote', 'get-url', 'origin');
  const m = remote?.match(/github\.com[/:]([^/]+)\/(.+?)(?:\.git)?\/?$/i);
  const dirty = (git(dir, 'status', '--porcelain') ?? '').split('\n').filter(Boolean).length;
  const ahead = Number(git(dir, 'rev-list', '--count', '@{u}..HEAD') ?? 0);
  return {
    owner: m?.[1] ?? null,
    repo: m?.[2] ?? null,
    updated: git(dir, 'log', '-1', '--format=%cI') || null,
    dirty,
    ahead,
  };
}

// ---------- network ----------
let TOKEN = process.env.GITHUB_TOKEN || '';
if (!TOKEN && !OFFLINE) { try { TOKEN = execFileSync('gh', ['auth', 'token'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* gh not installed */ } }

// Last good GitHub API answers, so a rate-limited run (60 req/h without a token) still knows homepages/Pages.
const CACHE_FILE = path.join(DASH, '.cache', 'github.json');
const cache = readJSON(CACHE_FILE) ?? {};
function saveCache() {
  fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
  fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2));
}

async function githubRepo(owner, repo) {
  const key = `${owner}/${repo}`.toLowerCase();
  const r = await githubRepoLive(owner, repo);
  if (!r.error) {
    cache[key] = r.missing ? { missing: true } : { html_url: r.html_url, name: r.name, owner: { login: r.owner.login }, description: r.description, homepage: r.homepage, has_pages: r.has_pages };
    return r;
  }
  if (cache[key]) { console.warn(`  ! GitHub API ${key}: ${r.error} – using cached data`); return cache[key]; }
  return r;
}

async function githubRepoLive(owner, repo) {
  let last = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'rithhub-dashboard-sync', ...(TOKEN && { Authorization: `Bearer ${TOKEN}` }) },
        signal: AbortSignal.timeout(20000),
      });
      if (res.status === 404) return { missing: true };
      if (res.status === 403 || res.status === 429) return { error: `rate limited (${res.status}) – set GITHUB_TOKEN` };
      if (!res.ok) { last = `HTTP ${res.status}`; }
      else return await res.json();
    } catch (e) { last = e.cause?.code ?? e.message; }
    if (attempt < 3) await new Promise((r) => setTimeout(r, 1000 * attempt));
  }
  return { error: last };
}

function isSafeHttpUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase().replace(/\.+$/, '');
  if (!host) return false;
  if (host === 'localhost' || host.endsWith('.localhost') || host === '0.0.0.0' || host === '[::1]' || host === '[::]') return false;
  if (host.endsWith('.local') || host.endsWith('.internal')) return false;
  if (/^(127\.|10\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return false;
  if (host.startsWith('[') && (host.includes('::ffff:127.') || host.includes('::ffff:10.') || host.includes('::ffff:169.254.') || host.includes('::ffff:192.168.') || /^\[::ffff:172\.(1[6-9]|2\d|3[01])\./.test(host))) return false;
  return true;
}

async function isUp(url) {
  if (!isSafeHttpUrl(url)) return false;
  for (const method of ['HEAD', 'GET']) {
    try {
      const res = await fetch(url, { method, redirect: 'follow', signal: AbortSignal.timeout(12000), headers: { 'User-Agent': 'Mozilla/5.0 rithhub-dashboard-sync' } });
      if (res.ok) return true;
      if (method === 'GET' || ![403, 405].includes(res.status)) return false;
    } catch { if (method === 'GET') return false; }
  }
  return false;
}

// ---------- main ----------
async function build(dir, prev) {
  const rel = path.relative(ROOT, dir).split(path.sep).join('/');
  const id = slug(rel);
  const pinned = new Set(prev?.pinned ?? []);
  const { type, tech, pkgs } = detect(dir);
  const readme = readmeInfo(dir);
  const g = gitInfo(dir);

  let github = g?.owner ? `https://github.com/${g.owner}/${g.repo}` : '';
  let repoName = g?.repo ?? '';
  let apiDescription = '';
  let isPrivate = Boolean(prev?.private);
  if (isPrivate) github = '';
  const candidates = [];
  if (prev?.live && pinned.has('live')) candidates.push(prev.live);

  if (g?.owner && !OFFLINE) {
    const r = await githubRepo(g.owner, g.repo);
    if (r.missing) { isPrivate = true; github = ''; }
    else if (!r.error) {
      isPrivate = false;
      github = r.html_url; repoName = r.name; apiDescription = r.description ?? '';
      if (r.homepage) candidates.push(r.homepage);
      if (r.has_pages) candidates.push(r.name.toLowerCase() === `${r.owner.login.toLowerCase()}.github.io` ? `https://${r.name}/` : `https://${r.owner.login.toLowerCase()}.github.io/${r.name}/`);
    } else {
      console.warn(`  ! GitHub API ${g.owner}/${g.repo}: ${r.error}`);
      if (prev?.github) github = prev.github;
      if (prev?.private) { isPrivate = true; github = ''; }
      candidates.push(`https://${g.owner.toLowerCase()}.github.io/${g.repo}/`); // guess GitHub Pages
    }
  }
  for (const p of pkgs) if (/^https?:/.test(p.homepage ?? '')) candidates.push(p.homepage);
  // README links only count if they look like *this* project (READMEs often link to sibling projects).
  const tokens = new Set([repoName, path.basename(dir)].flatMap((s) => s.toLowerCase().split(/[^a-z0-9]+/)).filter((t) => t.length >= 3));
  for (const url of readme.urls) {
    let u;
    try { u = new URL(url); } catch { continue; }
    const own = u.hostname.endsWith('.github.io')
      ? u.pathname.split('/')[1]?.toLowerCase() === repoName.toLowerCase()
      : u.hostname.split('.')[0].split('-').some((t) => tokens.has(t));
    if (own) candidates.push(url);
  }
  if (prev?.live) candidates.push(prev.live);

  let live = prev?.live ?? '';
  if (!OFFLINE) {
    live = '';
    for (const url of [...new Set(candidates.map((u) => u.trim()).filter(Boolean))]) {
      if (!isSafeHttpUrl(url)) continue;
      if (await isUp(url)) { live = url; break; }
    }
    if (!live && pinned.has('live') && prev?.live) live = prev.live;
  }

  const effectiveGithub = pinned.has('github') && prev && 'github' in prev ? prev.github : github;
  const status = live ? 'Live' : (!g || !effectiveGithub || g.dirty > 0 || g.ahead > 0) ? 'In progress' : 'Completed';

  const thumbFile = ['png', 'jpg', 'jpeg', 'webp', 'svg'].map((e) => `thumbnails/${id}.${e}`).find((f) => exists(path.join(DASH, f)));

  const auto = {
    id,
    folder: rel,
    name: prev?.name || prettyName(
      // keep the folder's casing (GoKH, EduCore) when it is the same name as the repo
      repoName && repoName.toLowerCase().replace(/[-_]/g, '') !== path.basename(dir).toLowerCase().replace(/[-_]/g, '') ? repoName : path.basename(dir),
    ),
    description: prev?.description || shorten(apiDescription || readme.description || pkgs[0]?.description || ''),
    type,
    tech,
    github,
    live,
    status,
    thumbnail: prev?.thumbnail || thumbFile || '',
    updated: g?.updated ?? null,
    private: isPrivate,
  };
  const out = { ...auto, repoKey: g?.owner ? `${g.owner}/${g.repo}`.toLowerCase() : `folder:${id}` };
  for (const key of pinned) if (prev && key in prev) out[key] = prev[key];
  if (prev?.hidden) out.hidden = true;
  if (prev?.order !== undefined) out.order = prev.order;
  if (prev?.shotUrl) out.shotUrl = prev.shotUrl;
  if (pinned.size) out.pinned = [...pinned];
  return out;
}

async function main() {
  const previous = readJSON(OUT);
  const prevById = new Map((previous?.projects ?? []).map((p) => [p.id, p]));
  const dirs = discover();
  console.log(`Scanning ${dirs.length} projects in ${ROOT}${OFFLINE ? ' (offline)' : ''}…`);

  const projects = [];
  const queue = [...dirs];
  const keepAlive = setInterval(() => {}, 1000); // keep Node alive while network calls are pending
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (queue.length) {
      const dir = queue.shift();
      const rel = path.relative(ROOT, dir).split(path.sep).join('/');
      const prev = prevById.get(slug(rel));
      // Hard limit per project so one hung network call can never stall the whole sync.
      let timer;
      let p;
      try {
        p = await Promise.race([
          build(dir, prev),
          new Promise((r) => { timer = setTimeout(() => r(null), 90000); }),
        ]);
      } finally {
        clearTimeout(timer);
      }
      if (!p) {
        console.warn(`  ! ${rel}: timed out, keeping previous data`);
        if (prev) {
          const repoKey = prev.github
            ? prev.github.replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '').toLowerCase()
            : `folder:${prev.id}`;
          projects.push({ ...prev, repoKey });
        }
        continue;
      }
      projects.push(p);
      console.log(`  ${p.status.padEnd(11)} ${p.name}${p.live ? `  → ${p.live}` : ''}`);
    }
  }));
  clearInterval(keepAlive);

  // Two folders cloned from the same repo → keep the most recently updated one.
  const byRepo = new Map();
  for (const p of projects) {
    const other = byRepo.get(p.repoKey);
    if (!other || (p.updated ?? '') > (other.updated ?? '')) byRepo.set(p.repoKey, p);
  }
  for (const p of projects) if (byRepo.get(p.repoKey) !== p) console.log(`  (duplicate clone skipped: ${p.folder})`);
  projects.splice(0, projects.length, ...byRepo.values());
  for (const p of projects) delete p.repoKey;
  projects.sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || (b.updated ?? '').localeCompare(a.updated ?? ''));

  const added = projects.filter((p) => !prevById.has(p.id)).map((p) => p.name);
  const removed = [...prevById.values()].filter((p) => !projects.some((q) => q.id === p.id)).map((p) => p.name);
  if (previous) {
    if (added.length) console.log(`+ New: ${added.join(', ')}`);
    if (removed.length) console.log(`- Gone from disk (removed): ${removed.join(', ')}`);
  }

  if (!OFFLINE && !DRY) saveCache();
  const data = { generated: new Date().toISOString(), githubUser: USER, projects };
  if (DRY) { console.log(JSON.stringify(data, null, 2)); return; }
  fs.writeFileSync(OUT, JSON.stringify(data, null, 2) + '\n');
  console.log(`✔ Wrote ${path.relative(process.cwd(), OUT) || OUT} (${projects.length} projects)`);
}

main().catch((e) => { console.error(e); process.exit(1); });
