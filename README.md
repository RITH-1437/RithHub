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
  - `assets/app.js` — Views, URL state, modals, theme, and GitHub live enrichment.

## Run locally

```bash
npm run dev        # builds minified assets, then serves http://127.0.0.1:5173
npm start          # serve without rebuilding
npm run build      # regenerate assets/styles.min.css + assets/app.min.js
```

## Sync & Thumbnails

```bash
npm run sync       # scan ../ folders & GitHub repos -> update projects.json
npm run sync:offline
npm run shots      # capture thumbnails/<id>.png via headless Chrome/Edge
```

## Deploy

GitHub Pages deploys automatically from `main` / `(root)`. Always run `npm run build` after editing `assets/*.css` or `assets/*.js` before committing.
