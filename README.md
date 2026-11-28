# RithHub Dashboard

A control center for all my projects: what's live, where the code is, and what's still in progress.

**Live:** https://rith-1437.github.io/RithHub/

- One card per project: screenshot, description, tech badges, status (**Live / In progress / No deploy**), *Visit site* and *GitHub* buttons
- Search (press <kbd>/</kbd>), filter by type and status, sort; filters are kept in the URL so views can be shared
- Dark / light mode (follows your system, remembers your choice)
- Responsive, fast, **100% static**: `index.html` + `assets/` + `projects.json`. No framework, no build step, no dependencies

## Run locally

```bash
npm run dev        # → http://localhost:5173  (fetch() doesn't work from file://)
```

## Keep it up to date

```bash
npm run sync       # re-scan the RithHub folder → update projects.json
npm run shots      # screenshot live sites that don't have a thumbnail yet
git add -A && git commit -m "sync projects" && git push   # Pages redeploys automatically
```

`npm run sync` scans every folder next to this one (`../`):

| What | How it's detected |
|---|---|
| Projects | any top-level folder that is a git repo or has project files; wrapper folders (e.g. `anime-verse/`) are searched one level deeper; duplicate clones of the same repo are merged |
| Type + tech | `package.json`, `composer.json`, `pom.xml`, `pubspec.yaml`, `*.csproj`, Python files, `index.html` |
| GitHub URL | `git remote origin` + GitHub API (renamed repos are followed) |
| Live URL | the first that responds: repo *homepage* → GitHub Pages → links in the README that match the project name |
| Status | **Live** if a URL responds · **In progress** if no repo, uncommitted/unpushed work or commits in the last 30 days · otherwise **No deploy** |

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

## Screenshots

`npm run shots` uses your installed Chrome/Edge headless (no Puppeteer). Options: `--all` to retake everything, `npm run shots -- gokh` for one project, `--wait=20000` for slow sites. Images are 640×400 PNGs in `thumbnails/`. Projects without one get a generated gradient card.

## Deploy

GitHub Pages: **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`**. Every push redeploys.
It also works on Vercel/Netlify as-is (framework preset "Other", no build command, output directory `.`).
