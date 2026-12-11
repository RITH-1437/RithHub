# RithHub · Project Monitoring Dashboard

A centralized, zero-dependency static project monitoring dashboard for software, academic, team, and personal projects.

**Live:** https://rith-1437.github.io/RithHub/

## What's in the dashboard

- **Overview** — 10 monitoring KPIs (total, active, completed, on hold, at risk, overdue projects, task counts, overall completion %), Status Donut, 9-Status Distribution, Project Health & Task Completion charts, Team Workload, Project Progress bars, Timeline Overview, Recent Activity, and clickable Deployment Pipeline.
- **Projects** — Cards or Table view with progress bars, health indicators, deadlines, search (`/`), multi-filter (category, monitoring status, deployment status, health, archive scope), sort, pagination, and Create / Edit / Archive / Delete modals.
- **Project Detail Pages** (`?view=project&id=<id>`) — Overview & deterministic Health breakdown, Tasks, Milestones, Gantt Timeline, Team workload, Activity log, and persistent Notes.
- **Tasks** — Global Task Management across all projects in Table or Kanban Board layout (`To Do`, `In Progress`, `Review`, `Blocked`, `Completed`), dependencies, priorities, assignees, and due dates.
- **Timeline** — Interactive Gantt & Milestone timeline (`All`, `30d`, `90d`) showing start dates, deadlines, delays, overlapping schedules, and milestones.
- **Alerts** — Actionable Monitoring & Alerts Center + topbar bell popover for delayed projects, projects at risk, overdue tasks, upcoming deadlines, completed milestones, and recently updated projects.
- **Reports & Data Backup** — Export Markdown status reports (`.md`), Portfolio CSV (`.csv`), or JSON backups (`.json`); import backups; clear or restore demo monitoring data.
- **Responsive & Accessible** — Desktop collapsible icon rail, mobile slide-over drawer (`<= 980px`), light/navy theme toggle, keyboard shortcuts (`/` search, `Esc` close/clear, `?` help), and GitHub Pages [`404.html`](404.html) route redirect.

## Architecture & Static Hosting Model

- **100% Static** — `index.html`, `404.html`, `assets/styles.min.css`, `assets/app.min.js`, `projects.json`, and `thumbnails/`.
- **Modular Source** (`scripts/build.mjs` bundles into `assets/*.min.*` with zero external dependencies):
  - `assets/store.js` — `LocalStorageAdapter` + `ProjectRepository` (`rithhub-monitoring-v1`) merging read-only `projects.json` baseline with device-local monitoring data (swappable with a backend API adapter).
  - `assets/monitoring.js` — Deterministic 6-rule health/risk engine, overview KPI metrics, alerts generator, and Markdown/CSV exporters.
  - `assets/charts.js` — Pure SVG/CSS charts and Gantt timeline renderer.
  - `assets/sync.js` — WebSocket client that applies remote state and broadcasts local changes.
  - `assets/app.js` — Views, URL state, modals, theme, and GitHub live enrichment.
- **Local live sync** - `scripts/ws-server.mjs` serves the dashboard and persists shared state to `data/monitoring-state.json`, so every tab/window stays in sync. It also watches `projects.json` and refreshes connected dashboards after `npm run sync`. The topbar **Live** pill shows a device count; click it to see which browsers/tabs are connected.

## Run locally

```bash
npm install        # once (installs the ws WebSocket server dependency)
npm run dev        # builds minified assets, then serves http://127.0.0.1:5173 with live sync
npm start          # serve without rebuilding
npm run build      # regenerate assets/styles.min.css + assets/app.min.js
npm run serve      # plain static server (no WebSocket sync)
```

Opening the workspace in VS Code starts the sync server automatically through `.vscode/tasks.json` (enable **Task: Allow Automatic Tasks** if prompted). Open <http://127.0.0.1:5173> in as many tabs or browsers as you like — project/task edits sync instantly, and `projects.json` changes are picked up automatically.

State is stored locally in `data/monitoring-state.json` (git-ignored). Static GitHub Pages hosting keeps working from localStorage; live sync is only active when the local server is running.

## Sync & Thumbnails

```bash
npm run sync       # scan ../ folders & GitHub repos -> update projects.json
npm run sync:offline
npm run shots      # capture thumbnails/<id>.png via headless Chrome/Edge
```

The live scan is bounded by a 240-second deadline by default. Pass
`--max-seconds=90` (or set `SYNC_MAX_SECONDS`) to change it; projects that do not
finish keep their previous entry instead of stalling the whole sync.

## Deploy

GitHub Pages deploys automatically from `main` / `(root)`. Always run `npm run build` after editing `assets/*.css` or `assets/*.js` before committing.
