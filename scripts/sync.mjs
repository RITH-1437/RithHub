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
 * Flags:  --offline      skip all network calls (GitHub API + live checks)
 *         --dry          print the result, don't write projects.json
 *         --max-seconds  overall network deadline (default 240; also SYNC_MAX_SECONDS)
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
const MAX_SECONDS = (() => {
  const arg = process.argv.find((a) => a.startsWith('--max-seconds='));
  const value = Number(arg?.split('=')[1] ?? process.env.SYNC_MAX_SECONDS ?? 240);
  return Number.isFinite(value) && value > 0 ? value : 240;
})();
const SKIP_DIRS = new Set(['node_modules', 'vendor', '.git', 'dist', 'build', '.next', 'target', 'out', '.venv', 'venv', '__pycache__', '.dart_tool']);
const ACRONYMS = { ai: 'AI', api: 'API', ui: 'UI', ux: 'UX', kh: 'KH', js: 'JS', css: 'CSS', html: 'HTML', ci: 'CI', cd: 'CD', cc: 'CC', gic: 'GIC' };
const TECH_ORDER = ['Next.js', 'React', 'Vue', 'Svelte', 'Flutter', 'Laravel', 'Spring Boot', '.NET', 'Three.js', 'GSAP', 'Framer Motion', 'TypeScript', 'Tailwind', 'Vite', 'PHP', 'Java', 'C#', 'Dart', 'Python', 'chess.js', 'HTML', 'CSS', 'JavaScript', 'Docker'];
const LANG_MAP = {
  javascript: 'JavaScript', typescript: 'TypeScript', html: 'HTML', css: 'CSS', scss: 'CSS',
  python: 'Python', php: 'PHP', java: 'Java', 'c#': 'C#', dart: 'Dart', dockerfile: 'Docker',
  vue: 'Vue', svelte: 'Svelte', 'blade': 'Laravel',
};
const TOPIC_MAP = {
  nextjs: 'Next.js', 'next-js': 'Next.js', react: 'React', reactjs: 'React', vue: 'Vue', vuejs: 'Vue',
  svelte: 'Svelte', flutter: 'Flutter', laravel: 'Laravel', 'spring-boot': 'Spring Boot', springboot: 'Spring Boot',
  dotnet: '.NET', 'threejs': 'Three.js', gsap: 'GSAP', 'framer-motion': 'Framer Motion',
  tailwindcss: 'Tailwind', tailwind: 'Tailwind', typescript: 'TypeScript', vite: 'Vite', docker: 'Docker',
};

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
const tsOf = (iso) => (iso ? Date.parse(iso) || 0 : 0);
function repoKeyOf(githubUrl) {
  return githubUrl
    ? githubUrl.replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '').toLowerCase()
    : '';
}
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

  return { type, tech: [...tech].sort((a, b) => (TECH_ORDER.indexOf(a) >>> 0) - (TECH_ORDER.indexOf(b) >>> 0)), pkgs };
}

function detectFromGitHub(langs, topics, name, readmeText) {
  const tech = new Set();
  for (const l of langs ?? []) {
    const mapped = LANG_MAP[l.toLowerCase()];
    if (mapped) tech.add(mapped);
  }
  for (const t of topics ?? []) {
    const mapped = TOPIC_MAP[t.toLowerCase()];
    if (mapped) tech.add(mapped);
  }
  if (/spring\s*boot/i.test(readmeText)) tech.add('Spring Boot');
  if (/laravel/i.test(readmeText)) tech.add('Laravel');
  if (/tailwind/i.test(readmeText)) tech.add('Tailwind');
  if (/\breact\b/i.test(readmeText)) tech.add('React');
  if (/next\.?js/i.test(readmeText)) tech.add('Next.js');
  if (/vue/i.test(readmeText)) tech.add('Vue');
  if (tech.has('Laravel')) tech.add('PHP');
  if (tech.has('Spring Boot')) tech.add('Java');

  const backend = tech.has('Laravel') || tech.has('PHP') || tech.has('Spring Boot') || tech.has('.NET');
  const frontend = ['React', 'Vue', 'Svelte', 'Next.js', 'Vite'].some((t) => tech.has(t));
  let type;
  if (name.toLowerCase() === USER.toLowerCase()) type = 'Profile';
  else if (/bot|agent/i.test(name)) type = 'Bot';
  else if (tech.has('Flutter') || tech.has('Dart')) type = 'Mobile';
  else if (backend && (frontend || tech.has('HTML') || tech.has('JavaScript'))) type = 'Full-stack';
  else if (backend) type = 'Backend';
  else if (frontend) type = 'Frontend';
  else if (tech.has('Python') && !tech.has('HTML')) type = 'Python';
  else type = 'Static';

  return { type, tech: [...tech].sort((a, b) => (TECH_ORDER.indexOf(a) >>> 0) - (TECH_ORDER.indexOf(b) >>> 0)) };
}

function parseReadmeText(text) {
  let description = '';
  let inCode = false;
  let para = [];
  const flushPara = () => {
    if (!para.length || description) { para = []; return; }
    const clean = para.join(' ').replace(/\*\*|__|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    if (clean.length >= 30 && !/bootstrapped with|create-next-app|^todo[\s:]/i.test(clean)) description = clean;
    para = [];
  };
  for (const raw of (text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('```')) { flushPara(); inCode = !inCode; continue; }
    if (inCode || !line || /^(#|<|!\[|\[!\[|>|\||-{3,}|[-*] |\d+\. )/.test(line)) { flushPara(); continue; }
    if (/:$/.test(line) && !para.length) continue;
    para.push(line);
  }
  flushPara();
  const urls = [...(text ?? '').matchAll(/https?:\/\/[a-z0-9.-]+\.(?:vercel\.app|netlify\.app|github\.io|pages\.dev|onrender\.com|railway\.app|fly\.dev|duckdns\.org)[^\s)\]"'`<>]*/gi)]
    .map((m) => m[0].replace(/[.,]+$/, ''))
    .filter((u) => !/your-|example|capsule-render|github-stats|readme-typing|shields\.io|\/api[/?]/i.test(u));
  return { description, urls: [...new Set(urls)] };
}

function readmeInfo(dir) {
  const file = ls(dir).find((n) => /^readme(\.md)?$/i.test(n));
  return parseReadmeText(file ? readText(path.join(dir, file)) : '');
}

function shorten(s, max = 170) {
  if (!s || s.length <= max) return s ?? '';
  return s.slice(0, s.lastIndexOf(' ', max)).replace(/[,;:\s]+$/, '') + '…';
}

// Files with real changes: untracked files plus tracked files whose content differs from HEAD.
// Line-ending-only differences (CRLF vs LF, common when a Windows checkout is read from WSL)
// are not changes, so they must not flip a finished project back to "In progress".
function dirtyCount(dir) {
  const lines = (out) => (out ?? '').split('\n').filter(Boolean);
  const untracked = lines(git(dir, 'ls-files', '--others', '--exclude-standard')).length;
  const changed = lines(git(dir, 'diff', 'HEAD', '--ignore-cr-at-eol', '--numstat')).filter((row) => {
    const [added, removed] = row.split('\t');
    return added === '-' || Number(added) + Number(removed) > 0; // '-' = binary change
  }).length;
  return untracked + changed;
}

function gitInfo(dir) {
  if (!exists(path.join(dir, '.git'))) return null;
  const remote = git(dir, 'remote', 'get-url', 'origin');
  const m = remote?.match(/github\.com[/:]([^/]+)\/(.+?)(?:\.git)?\/?$/i);
  const dirty = dirtyCount(dir);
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

const userRepos = new Map();
const ghHeaders = () => ({ Accept: 'application/vnd.github+json', 'User-Agent': 'rithhub-dashboard-sync', ...(TOKEN && { Authorization: `Bearer ${TOKEN}` }) });

async function fetchUserRepos(user) {
  if (OFFLINE) return [];
  try {
    const res = await fetch(`https://api.github.com/users/${encodeURIComponent(user)}/repos?per_page=100&type=owner&sort=pushed`, {
      headers: ghHeaders(),
      signal: AbortSignal.timeout(20000),
    });
    if (res.ok) {
      const list = await res.json();
      if (Array.isArray(list)) {
        const own = list.filter((r) => !r.fork);
        for (const r of own) {
          const key = `${r.owner.login}/${r.name}`.toLowerCase();
          userRepos.set(key, r);
          cache[key] = {
            html_url: r.html_url, name: r.name, owner: { login: r.owner.login },
            description: r.description, homepage: r.homepage, has_pages: r.has_pages,
            pushed_at: r.pushed_at, language: r.language, topics: r.topics ?? [],
            default_branch: r.default_branch, stargazers_count: r.stargazers_count,
          };
        }
        return own;
      }
    }
    console.warn(`  ! GitHub repos API (${user}): HTTP ${res.status} – scraping GitHub profile HTML`);
  } catch (e) {
    console.warn(`  ! GitHub repos API (${user}): ${e.message} – scraping GitHub profile HTML`);
  }
  return scrapeGitHubProfileRepos(user);
}

async function scrapeGitHubProfileRepos(user) {
  try {
    const res = await safeFetch(`https://github.com/${encodeURIComponent(user)}?tab=repositories`, {
      headers: { 'User-Agent': 'Mozilla/5.0 rithhub-dashboard-sync', Accept: 'text/html' },
    });
    if (!res || !res.ok) return [];
    const html = await readTextLimited(res, 524288);
    const items = [];
    const blockRe = /<li[^>]*itemprop="owns"[\s\S]*?<\/li>/gi;
    for (const m of html.matchAll(blockRe)) {
      const block = m[0];
      const nameMatch = block.match(/itemprop="name codeRepository"[^>]*>\s*([^<\s]+)\s*</i);
      if (!nameMatch) continue;
      const name = decodeHtml(nameMatch[1].trim());
      if (/forked from/i.test(block)) continue;
      const desc = decodeHtml(block.match(/itemprop="description"[^>]*>([\s\S]*?)<\/p>/i)?.[1] ?? '').replace(/\s+/g, ' ').trim();
      const lang = decodeHtml(block.match(/itemprop="programmingLanguage"[^>]*>([^<]+)</i)?.[1] ?? '').trim();
      const pushed_at = block.match(/<relative-time[^>]+datetime="([^"]+)"/i)?.[1] ?? null;
      const repo = {
        name, html_url: `https://github.com/${user}/${name}`,
        owner: { login: user }, description: desc || null,
        homepage: null, has_pages: false, pushed_at,
        language: lang || null, topics: [], default_branch: 'main',
      };
      const key = `${user}/${name}`.toLowerCase();
      userRepos.set(key, repo);
      items.push(repo);
    }
    return items;
  } catch {
    return [];
  }
}

async function githubRepo(owner, repo) {
  const key = `${owner}/${repo}`.toLowerCase();
  if (userRepos.has(key)) return userRepos.get(key);
  const r = await githubRepoLive(owner, repo);
  if (!r.error) {
    cache[key] = r.missing ? { missing: true } : {
      html_url: r.html_url, name: r.name, owner: { login: r.owner.login },
      description: r.description, homepage: r.homepage, has_pages: r.has_pages,
      pushed_at: r.pushed_at, language: r.language, topics: r.topics ?? [],
      default_branch: r.default_branch, stargazers_count: r.stargazers_count,
    };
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
        headers: ghHeaders(),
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

async function fetchRemoteLanguages(owner, repo) {
  try {
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/languages`, { headers: ghHeaders(), signal: AbortSignal.timeout(10000) });
    if (res.ok) return Object.keys(await res.json());
  } catch { /* ignore */ }
  return [];
}

async function fetchRemoteReadme(owner, repo, branch = 'main') {
  for (const b of [...new Set([branch, 'main', 'master'].filter(Boolean))]) {
    try {
      const res = await safeFetch(`https://raw.githubusercontent.com/${owner}/${repo}/${b}/README.md`, { headers: { 'User-Agent': 'rithhub-dashboard-sync' } });
      if (res && res.ok) return await readTextLimited(res, 131072);
    } catch { /* try next branch */ }
  }
  return '';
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

async function safeFetch(url, options = {}) {
  let current = url;
  for (let hop = 0; hop < 6; hop++) {
    if (!isSafeHttpUrl(current)) return null;
    const res = await fetch(current, {
      ...options,
      redirect: 'manual',
      signal: options.signal ?? AbortSignal.timeout(12000),
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      try { await res.body?.cancel(); } catch { /* ignore */ }
      if (!loc) return null;
      try { current = new URL(loc, current).href; } catch { return null; }
      continue;
    }
    return res;
  }
  return null;
}

async function readTextLimited(res, maxBytes = 262144) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    try { await reader.cancel(); } catch { /* ignore */ }
  }
  return Buffer.concat(chunks).slice(0, maxBytes).toString('utf8');
}

function decodeHtml(str) {
  return (str ?? '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function extractMeta(html, baseUrl) {
  const title = decodeHtml(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').replace(/\s+/g, ' ').trim();
  const metaContent = (key) => {
    for (const m of html.matchAll(/<meta\s+([^>]+)>/gi)) {
      const attrs = m[1];
      const name = (attrs.match(/(?:name|property)=["']([^"']+)["']/i)?.[1] ?? '').toLowerCase();
      if (name === key) {
        const val = attrs.match(/content=["']([^"']*)["']/i)?.[1];
        if (val) return decodeHtml(val).replace(/\s+/g, ' ').trim();
      }
    }
    return '';
  };
  const description = metaContent('description') || metaContent('og:description') || metaContent('twitter:description');
  const rawImage = metaContent('og:image') || metaContent('twitter:image');
  let image = '';
  if (rawImage) {
    try {
      const resolved = new URL(rawImage, baseUrl).href;
      if (isSafeHttpUrl(resolved)) image = resolved;
    } catch { /* ignore invalid image URL */ }
  }
  return { title, description, image };
}

async function scrapeSite(url) {
  if (!isSafeHttpUrl(url)) return { ok: false, transient: false };
  for (let attempt = 1; attempt <= 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    try {
      const res = await safeFetch(url, {
        method: 'GET',
        signal: ctrl.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 rithhub-dashboard-sync',
          Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
        },
      });
      if (!res || res.headers.get('x-vercel-error')) {
        try { await res?.body?.cancel(); } catch { /* ignore */ }
        return { ok: false, transient: false };
      }
      if (!res.ok) {
        try { await res.body?.cancel(); } catch { /* ignore */ }
        const transient = res.status === 403 || res.status === 408 || res.status === 429 || (res.status >= 502 && res.status <= 504) || (res.status >= 520 && res.status <= 526);
        return { ok: false, transient };
      }
      const ct = (res.headers.get('content-type') ?? '').toLowerCase();
      if (!ct.includes('text/html') && !ct.includes('xhtml')) {
        try { await res.body?.cancel(); } catch { /* ignore */ }
        return { ok: true, url, title: '', description: '', image: '' };
      }
      const html = await readTextLimited(res, 262144);
      const meta = extractMeta(html, res.url || url);
      if (/^(404\b|deployment not found|page not found|site not found)/i.test(meta.title)) return { ok: false, transient: false };
      return { ok: true, url, title: meta.title, description: meta.description, image: meta.image };
    } catch {
      if (attempt < 2) await new Promise((r) => setTimeout(r, 400));
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, transient: true };
}

// ---------- main ----------
function ownReadmeUrls(urls, ...names) {
  const tokens = new Set(names.flatMap((s) => (s ?? '').toLowerCase().split(/[^a-z0-9]+/)).filter((t) => t.length >= 3));
  const out = [];
  for (const url of urls) {
    let u;
    try { u = new URL(url); } catch { continue; }
    const own = u.hostname.endsWith('.github.io')
      ? names.some((n) => n && u.pathname.split('/')[1]?.toLowerCase() === n.toLowerCase())
      : u.hostname.split('.')[0].split('-').some((t) => tokens.has(t));
    if (own) out.push(url);
  }
  return out;
}

async function resolveLiveSite(candidates, prev, pinned) {
  let live = prev?.live ?? '';
  let scraped = { title: '', description: '', image: '' };
  if (!OFFLINE) {
    live = '';
    let prevTransient = false;
    for (const url of [...new Set(candidates.map((u) => u.trim()).filter(Boolean))]) {
      const res = await scrapeSite(url);
      if (res.ok) {
        live = url;
        scraped = res;
        break;
      }
      if (prev?.live && url === prev.live.trim() && res.transient) prevTransient = true;
    }
    if (!live && prev?.live && (pinned.has('live') || prevTransient)) live = prev.live;
  }
  return { live, scraped };
}

function finalizeProject(auto, prev, pinned, repoKey) {
  const out = { ...auto, repoKey };
  for (const key of pinned) if (prev && key in prev) out[key] = prev[key];
  if (prev?.hidden) out.hidden = true;
  if (prev?.order !== undefined) out.order = prev.order;
  if (prev?.shotUrl) out.shotUrl = prev.shotUrl;
  if (pinned.size) out.pinned = [...pinned];
  return out;
}

function newestTimestamp(localIso, remoteIso) {
  if (!localIso) return remoteIso ?? null;
  if (!remoteIso) return localIso;
  const l = new Date(localIso).getTime(), r = new Date(remoteIso).getTime();
  return !Number.isNaN(r) && (Number.isNaN(l) || r - l > 60000) ? remoteIso : localIso;
}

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
  let pushedAt = null;
  let isPrivate = Boolean(prev?.private);
  if (isPrivate) github = '';
  const candidates = [];
  if (prev?.live && pinned.has('live')) candidates.push(prev.live);

  if (g?.owner && !OFFLINE) {
    const r = await githubRepo(g.owner, g.repo);
    if (r.missing) { isPrivate = true; github = ''; }
    else if (!r.error) {
      isPrivate = false;
      github = r.html_url; repoName = r.name; apiDescription = r.description ?? ''; pushedAt = r.pushed_at ?? null;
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
  candidates.push(...ownReadmeUrls(readme.urls, repoName, path.basename(dir)));
  if (prev?.live) candidates.push(prev.live);

  const { live, scraped } = await resolveLiveSite(candidates, prev, pinned);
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
    description: prev?.description || shorten(apiDescription || readme.description || pkgs[0]?.description || scraped.description || ''),
    type,
    tech,
    github,
    live,
    status,
    thumbnail: prev?.thumbnail || thumbFile || scraped.image || '',
    updated: newestTimestamp(g?.updated ?? null, pushedAt),
    private: isPrivate,
  };
  return finalizeProject(auto, prev, pinned, g?.owner ? `${g.owner}/${g.repo}`.toLowerCase() : `folder:${id}`);
}

async function buildRemote(repo, prev, id = slug(repo.name)) {
  const pinned = new Set(prev?.pinned ?? []);
  const owner = repo.owner.login;
  const [langs, readmeText] = await Promise.all([
    fetchRemoteLanguages(owner, repo.name),
    fetchRemoteReadme(owner, repo.name, repo.default_branch),
  ]);
  if (!langs.length && repo.language) langs.push(repo.language);
  const readme = parseReadmeText(readmeText);
  const { type, tech } = detectFromGitHub(langs, repo.topics, repo.name, `${readmeText}\n${repo.description ?? ''}`);

  const candidates = [];
  if (prev?.live && pinned.has('live')) candidates.push(prev.live);
  if (repo.homepage) candidates.push(repo.homepage);
  if (repo.has_pages) candidates.push(repo.name.toLowerCase() === `${owner.toLowerCase()}.github.io` ? `https://${repo.name}/` : `https://${owner.toLowerCase()}.github.io/${repo.name}/`);
  candidates.push(...ownReadmeUrls(readme.urls, repo.name));
  if (prev?.live) candidates.push(prev.live);

  const { live, scraped } = await resolveLiveSite(candidates, prev, pinned);
  const status = live ? 'Live' : 'Completed';
  const thumbFile = ['png', 'jpg', 'jpeg', 'webp', 'svg'].map((e) => `thumbnails/${id}.${e}`).find((f) => exists(path.join(DASH, f)));

  const auto = {
    id,
    folder: prev?.folder ?? '',
    name: prev?.name || prettyName(repo.name),
    description: prev?.description || shorten(repo.description || readme.description || scraped.description || ''),
    type,
    tech,
    github: repo.html_url,
    live,
    status,
    thumbnail: prev?.thumbnail || thumbFile || scraped.image || '',
    updated: repo.pushed_at ?? prev?.updated ?? null,
    private: false,
  };
  return finalizeProject(auto, prev, pinned, `${owner}/${repo.name}`.toLowerCase());
}

async function main() {
  const previous = readJSON(OUT);
  const prevById = new Map((previous?.projects ?? []).map((p) => [p.id, p]));
  const prevByRepo = new Map();
  for (const p of previous?.projects ?? []) {
    const k = repoKeyOf(p.github);
    if (k && !prevByRepo.has(k)) prevByRepo.set(k, p);
  }
  const dirs = discover();
  console.log(`Scanning ${dirs.length} local projects in ${ROOT}${OFFLINE ? ' (offline)' : ''}…`);

  const remoteRepos = await fetchUserRepos(USER);
  if (remoteRepos.length) console.log(`Retrieved ${remoteRepos.length} public repositories from GitHub (${USER})…`);

  const projects = [];
  const queue = [...dirs];
  const deadline = Date.now() + MAX_SECONDS * 1000;
  const timeLeft = () => Math.max(0, deadline - Date.now());
  const keepPrevious = (prev) => {
    if (!prev) return;
    const repoKey = repoKeyOf(prev.github) || `folder:${prev.id}`;
    projects.push({ ...prev, repoKey });
  };
  const keepRemaining = () => {
    let kept = 0;
    while (queue.length) {
      const dir = queue.shift();
      const rel = path.relative(ROOT, dir).split(path.sep).join('/');
      const prev = prevById.get(slug(rel));
      if (prev) { keepPrevious(prev); kept++; }
    }
    if (kept) console.warn(`  ! Global sync deadline (${MAX_SECONDS}s) reached; kept previous data for ${kept} project(s)`);
  };
  const keepAlive = setInterval(() => {}, 1000); // keep Node alive while network calls are pending
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (queue.length) {
      if (timeLeft() <= 0) { keepRemaining(); break; }
      const dir = queue.shift();
      const rel = path.relative(ROOT, dir).split(path.sep).join('/');
      const prev = prevById.get(slug(rel));
      // Hard limit per project so one hung network call can never stall the whole sync.
      let timer;
      let p;
      try {
        p = await Promise.race([
          build(dir, prev),
          new Promise((r) => { timer = setTimeout(() => r(null), Math.min(60000, timeLeft())); }),
        ]);
      } finally {
        clearTimeout(timer);
      }
      if (!p) {
        const why = timeLeft() <= 0 ? `global deadline ${MAX_SECONDS}s` : 'timed out';
        console.warn(`  ! ${rel}: ${why}, keeping previous data`);
        keepPrevious(prev);
        continue;
      }
      projects.push(p);
      console.log(`  ${p.status.padEnd(11)} ${p.name}${p.live ? `  → ${p.live}` : ''}`);
    }
  }));

  // Two folders cloned from the same repo → keep the most recently updated one.
  const byRepo = new Map();
  for (const p of projects) {
    const other = byRepo.get(p.repoKey);
    if (!other || tsOf(p.updated) > tsOf(other.updated)) byRepo.set(p.repoKey, p);
  }
  for (const p of projects) if (byRepo.get(p.repoKey) !== p) console.log(`  (duplicate clone skipped: ${p.folder})`);

  const usedIds = new Set();
  for (const p of byRepo.values()) {
    if (usedIds.has(p.id)) {
      const base = p.id;
      let n = 2;
      while (usedIds.has(`${base}-${n}`)) n++;
      p.id = `${base}-${n}`;
    }
    usedIds.add(p.id);
  }

  // Also include public non-fork GitHub repos that don't have a local clone on disk.
  const missingRemote = remoteRepos.filter((r) => {
    const key = `${r.owner.login}/${r.name}`.toLowerCase();
    return !IGNORE.has(r.name) && !byRepo.has(key);
  });
  if (missingRemote.length) {
    if (timeLeft() <= 0) {
      const kept = [...prevByRepo.values()].filter(
        (p) => p.folder === '' && !byRepo.has(repoKeyOf(p.github)),
      );
      for (const p of kept) byRepo.set(repoKeyOf(p.github), p);
      console.warn(`  ! Global sync deadline (${MAX_SECONDS}s) reached; kept ${kept.length} GitHub-only project(s) from previous data`);
    } else {
      console.log(`Discovering ${missingRemote.length} GitHub-only project(s)…`);
      const rQueue = [...missingRemote];
      await Promise.all(Array.from({ length: 3 }, async () => {
        while (rQueue.length) {
          if (timeLeft() <= 0) {
            console.warn(`  ! Global sync deadline (${MAX_SECONDS}s) reached; skipped ${rQueue.length} GitHub-only project(s)`);
            for (const repo of rQueue) {
              const key = `${repo.owner.login}/${repo.name}`.toLowerCase();
              const prev = prevByRepo.get(key);
              if (prev) byRepo.set(repoKeyOf(prev.github) || key, prev);
            }
            rQueue.length = 0;
            break;
          }
          const repo = rQueue.shift();
          const key = `${repo.owner.login}/${repo.name}`.toLowerCase();
          const baseId = slug(repo.name);
          const prev = prevByRepo.get(key) ?? (!usedIds.has(baseId) ? prevById.get(baseId) : undefined);
          let id = prev?.id && !usedIds.has(prev.id) ? prev.id : baseId;
          if (usedIds.has(id)) {
            let n = 2;
            while (usedIds.has(`${baseId}-${n}`)) n++;
            id = `${baseId}-${n}`;
          }
          usedIds.add(id);
          let timer;
          let p;
          try {
            p = await Promise.race([
              buildRemote(repo, prev, id),
              new Promise((r) => { timer = setTimeout(() => r(null), Math.min(45000, timeLeft())); }),
            ]);
          } finally {
            clearTimeout(timer);
          }
          if (!p) {
            console.warn(`  ! ${key}: timed out, keeping previous data`);
            if (prev) byRepo.set(repoKeyOf(prev.github) || key, prev);
            continue;
          }
          byRepo.set(p.repoKey, p);
          console.log(`  ${p.status.padEnd(11)} ${p.name} (GitHub)${p.live ? `  → ${p.live}` : ''}`);
        }
      }));
    }
  }
  clearInterval(keepAlive);

  projects.splice(0, projects.length, ...byRepo.values());
  for (const p of projects) delete p.repoKey;
  projects.sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || tsOf(b.updated) - tsOf(a.updated));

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

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
