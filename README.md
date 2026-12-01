# RithHub Dashboard

A glassmorphic control center for all my projects: what's live, where the code is, and what's still in progress.

**Live:** https://rith-1437.github.io/RithHub/

## What's in the dashboard

- **Overview** — hero, 4 animated KPI cards, status donut, top-technology bars, a recent-activity timeline and a clickable **project flow diagram** (All → In progress → Live, with a Completed branch; animated solid-color connectors)
- **Projects** — one card per project: screenshot, description, tech badges, status, *Visit site* and *GitHub* buttons
- **Analytics** — KPIs + charts only; **Activity** — full-width timeline
- **Refresh** — re-fetches `projects.json` with a spinning icon and solid-color **skeleton placeholders** while loading; initial load uses the same skeletons
- **Collapsible sidebar**: click the chevron to shrink it to an icon rail and expand it again; the choice is remembered. Clicking a nav item while collapsed expands the sidebar first. On mobile the sidebar becomes a built-in horizontal nav bar (no menu button needed).
- The **Projects** nav item expands into a submenu of project types — click one to filter; KPI cards and quick filters are clickable too
- Search (press <kbd>/</kbd>), filter by type/status, sort; filters **and the current view** live in the URL so views can be shared/bookmarked
- **Light / navy mode** — the theme toggle switches between a light palette and a deep-navy palette (follows your system, remembers your choice), with a smooth transition
- **Solid-color palette only** — no gradients anywhere; glass surfaces use translucent solid colors and blur, and border radii come from shared `--radius-*` tokens
- Responsive, reduced-motion friendly, **100% static**: `index.html` + `assets/` + `projects.json`. No framework, no runtime dependencies

### Performance / compression

- `npm run build` minifies `assets/styles.css` → `styles.min.css` and `assets/app.js` → `app.min.js` (zero dependencies, with a JS syntax check). `index.html` loads the minified files.
- `scripts/serve.mjs` gzips HTML/CSS/JS/JSON on the fly and sends `Vary: Accept-Encoding` — no plugin needed. GitHub Pages / Vercel / Netlify gzip automatically.
- Thumbnails are also stored as compressed **WebP** (`thumbnails/*.webp`, ~87% smaller than the PNGs). Cards load WebP first and fall back to the original PNG if needed.
- Animations use only `transform`, `opacity` and short width transitions; `prefers-reduced-motion` disables them.

## Run locally

```bash
npm run dev        # builds minified assets, then → http://localhost:5173  (port 5173)
npm start          # serve without rebuilding
npm run build      # regenerate assets/*.min.*
```

`fetch()` doesn't work from `file://`, so use the local server (or any static host).

## Keep it up to date

```bash
npm run sync       # re-scan the RithHub folder → update projects.json
npm run shots      # screenshot live sites that don't have a thumbnail yet
npm run build      # after editing CSS/JS
git add -A && git commit -m "sync projects" && git push   # Pages redeploys automatically
```

`npm run sync` scans every folder next to this one (`../`):

| What | How it's detected |
|---|---|
| Projects | any top-level folder that is a git repo or has project files; wrapper folders (e.g. `anime-verse/`) are searched one level deeper; duplicate clones of the same repo are merged |
| Type + tech | `package.json`, `composer.json`, `pom.xml`, `pubspec.yaml`, `*.csproj`, Python files, `index.html` |
| GitHub URL | `git remote origin` + GitHub API (renamed repos are followed) |
| Live URL | the first that responds: repo *homepage* → GitHub Pages → links in the README that match the project name |
| Status | **Live** if a URL responds · **In progress** if no repo, not pushed to GitHub, or uncommitted/unpushed work · **Completed** if clean and pushed with no live web deploy |

Options: `npm run sync:offline` (no network), `node scripts/sync.mjs --dry` (print only).
Without a token the GitHub API allows 60 requests/hour; set `GITHUB_TOKEN` (or install the `gh` CLI and log in) for more. Answers are cached in `.cache/`.

### Editing `projects.json` by hand

Sync keeps your edits:

- `name`, `description`, `thumbnail` are only filled in when empty, so you can rewrite them freely
- `"pinned": ["live", "type"]` → sync never touches those fields for that project
- `"hidden": true` → not shown on the dashboard (still listed in `projects.json`)
- `"order": 1` → shown first
- `"shotUrl": "https://…/page"` → page to screenshot instead of the live URL

Project fields: `id, folder, name, description, type, tech[], github, live, status, thumbnail, updated, private`.

Scan settings live in `sync.config.json` (`root`, `githubUser`, `ignore`).

### Re-compressing thumbnails

`npm run shots` writes PNGs. If you add/retake screenshots, regenerate the WebP copies with Python + Pillow:

```bash
python -c "from PIL import Image; from pathlib import Path; [Image.open(f).convert('RGB').save(f.with_suffix('.webp'),'WEBP',quality=74,method=6) for f in Path('thumbnails').glob('*.png')]"
```

The dashboard falls back to PNG, so this is an optimization, not a requirement.

## Screenshots

`npm run shots` uses your installed Chrome/Edge headless (no Puppeteer). Options: `--all` to retake everything, `npm run shots -- gokh` for one project, `--wait=20000` for slow sites. Images are 640×400 PNGs in `thumbnails/`. Projects without one get a generated solid-color card.

## Deploy

GitHub Pages: **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`**. Every push redeploys.
It also works on Vercel/Netlify as-is (framework preset "Other", no build command, output directory `.`) — but run `npm run build` before committing if you changed CSS/JS.
