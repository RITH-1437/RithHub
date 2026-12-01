/* RithHub Monitoring Dashboard — Main Application Controller.
 * Bundles with store.js, monitoring.js, and charts.js via `npm run build` -> assets/app.min.js. */
(() => {
  const RithHub = (window.RithHub = window.RithHub || {});
  const { Schema, ProjectRepository, LocalStorageAdapter } = RithHub;
  const { evaluateProjectHealth, computeOverviewStats, generateAlerts, generateMarkdownReport, generateProjectsCsv, HEALTH_RULES, todayStr } = RithHub.Monitoring;
  const { renderHealthChart, renderTaskCompletionChart, renderProjectProgressList, renderGanttTimeline, renderAllStatusChart, renderTeamWorkloadChart } = RithHub.Charts;

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  const els = {
    main: $('#main'), nav: $('#nav'), crumb: $('#crumb-current'), sidebar: $('#sidebar'),
    sidebarBackdrop: $('#sidebar-backdrop'), sidebarToggle: $('#sidebar-toggle'), sidebarClose: $('#sidebar-close'),
    mobileMenuBtn: $('#mobile-menu-btn'), subnav: $('#subnav-projects'), quick: $('#quick-filters'),
    kpis: $('#kpis'), donut: $('#donut'), donutTotal: $('#donut-total'),
    segs: $$('.donut__seg', $('#donut')), legend: $('#legend'),
    healthChart: $('#health-chart'), taskCompletionChart: $('#task-completion-chart'),
    progressBars: $('#progress-bars'), allStatusBars: $('#all-status-bars'), workloadBars: $('#workload-bars'),
    bars: $('#bars'), timeline: $('#timeline'),
    timelineOverview: $('#timeline-overview'), activityTypeFilter: $('#activity-type-filter'),
    openFullTimeline: $('#open-full-timeline'), btnViewRules: $('#btn-view-rules'),
    analyticsEmpty: $('#analytics-empty'),
    heroSub: $('#hero-sub'), synced: $('#synced'), syncDot: $('#sync-dot'), profile: $('#profile-link'),
    search: $('#search'), sort: $('#sort'), archiveFilter: $('#archive-filter'),
    healthFilter: $('#health-filter'), monitorStatusFilter: $('#monitor-status-filter'),
    statusFilters: $('#status-filters'), types: $('#type-filters'),
    count: $('#result-count'), grid: $('#grid'), empty: $('#empty'), reset: $('#reset'), pagination: $('#pagination'),
    projectsSection: $('#projects'),
    viewTasks: $('#view-tasks'), viewTimeline: $('#view-timeline'), viewAlerts: $('#view-alerts'), viewProject: $('#view-project'),
    theme: $('#theme-toggle'), tpl: $('#card-tpl'), refresh: $('#refresh'), flow: $('#flow'), flowBar: $('#flow-bar'),
    btnNewProject: $('#btn-new-project'), heroNewProject: $('#hero-new-project'), heroExportReport: $('#hero-export-report'),
    bellToggle: $('#bell-toggle'), bellBadge: $('#bell-badge'), alertPopover: $('#alert-popover'),
    navTasksCount: $('#nav-tasks-count'), navAlertsCount: $('#nav-alerts-count'), quickRiskCount: $('#quick-risk-count'),
    demoBanner: $('#demo-banner'), bannerDataBtn: $('#banner-data-btn'), bannerClearDemo: $('#banner-clear-demo'),
    openDataModal: $('#open-data-modal'), storageBadge: $('#storage-badge'),
    modalBackdrop: $('#modal-backdrop'), modalDialog: $('#modal-dialog'), modalTitle: $('#modal-title'),
    modalBody: $('#modal-body'), modalClose: $('#modal-close'), toastRegion: $('#toast-region'),
  };

  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const VIEWS = {
    overview: 'Overview',
    projects: 'Projects',
    tasks: 'Tasks',
    timeline: 'Timeline',
    alerts: 'Alerts',
    analytics: 'Analytics',
    activity: 'Activity',
    project: 'Project Details',
  };
  const VALID_SORTS = ['updated', 'deadline', 'progress', 'priority', 'name', 'status'];
  const VALID_DEPLOY_STATUSES = ['All', 'Live', 'Completed', 'In progress'];
  const PRIORITY_RANK = { Critical: 0, High: 1, Medium: 2, Low: 3 };
  const DEPLOY_RANK = { Live: 0, Completed: 1, 'In progress': 2 };
  const PER_PAGE = 9;

  const repo = new ProjectRepository(new LocalStorageAdapter());

  // ---------- URL & State ----------
  function readStateFromURL() {
    const p = new URLSearchParams(location.search);
    const sortParam = p.get('sort');
    const rawStatus = p.get('status');
    const statusParam = rawStatus === 'No deploy' || rawStatus === 'Done' ? 'Completed' : rawStatus;
    const pageParam = Number.parseInt(p.get('page'), 10);
    const monParam = p.get('monStatus') ?? 'All';
    const viewParam = p.get('view');
    return {
      q: p.get('q') ?? '',
      type: p.get('type') ?? 'All',
      status: VALID_DEPLOY_STATUSES.includes(statusParam) ? statusParam : 'All',
      monStatus: monParam === 'All' || Schema.PROJECT_STATUSES.includes(monParam) ? monParam : 'All',
      health: p.get('health') ?? 'All',
      archive: ['active', 'archived', 'all'].includes(p.get('archive')) ? p.get('archive') : 'active',
      sort: VALID_SORTS.includes(sortParam) ? sortParam : 'updated',
      view: VIEWS[viewParam] ? viewParam : 'overview',
      projectId: p.get('id') ?? '',
      projectTab: p.get('tab') ?? 'overview',
      page: Number.isFinite(pageParam) && pageParam >= 1 ? pageParam : 1,
      activityType: p.get('act') ?? 'All',
      timelineRange: Number(p.get('range')) || 0,
      taskStatus: p.get('tStatus') ?? 'All',
      taskPriority: p.get('tPrio') ?? 'All',
      taskProject: p.get('tProj') ?? 'All',
      taskSort: p.get('tSort') ?? 'dueDate',
      taskLayout: p.get('tLayout') === 'board' ? 'board' : 'table',
      projLayout: p.get('pLayout') === 'table' ? 'table' : 'grid',
      alertCat: p.get('aCat') ?? 'All',
    };
  }

  let state = readStateFromURL();
  let allProjects = [];
  let cachedAlerts = [];
  let donutFrame = 0;
  let kpiSettleTimer = 0;
  const countFrames = new Set();

  function showToast(msg) {
    if (!els.toastRegion) return;
    const node = document.createElement('div');
    node.className = 'toast';
    node.textContent = msg;
    els.toastRegion.appendChild(node);
    setTimeout(() => node.remove(), 2800);
  }

  function downloadFile(filename, text, mime = 'text/plain;charset=utf-8') {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Give the browser time to start the download before releasing the blob URL.
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  const settleFrame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function setButtonLoading(btn, loading, label = 'Loading…') {
    if (!btn) return;
    if (loading) {
      if (!btn.dataset.idleHtml) btn.dataset.idleHtml = btn.innerHTML;
      btn.disabled = true;
      btn.classList.add('is-busy');
      btn.setAttribute('aria-busy', 'true');
      btn.innerHTML = `<span class="btn__spinner" aria-hidden="true"></span><span>${escapeHTML(label)}</span>`;
    } else {
      btn.disabled = false;
      btn.classList.remove('is-busy');
      btn.removeAttribute('aria-busy');
      if (btn.dataset.idleHtml) { btn.innerHTML = btn.dataset.idleHtml; delete btn.dataset.idleHtml; }
    }
  }

  function setExportStatus(node, text, loading = false) {
    if (!node) return;
    node.classList.toggle('is-loading', loading);
    node.innerHTML = loading
      ? `<span class="btn__spinner" aria-hidden="true"></span><span>${escapeHTML(text)}</span>`
      : escapeHTML(text);
  }

  // ---------- Helpers ----------
  const norm = (s) => (s ?? '').toString().toLowerCase();
  const escapeHTML = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const easeOut = (p) => 1 - Math.pow(1 - p, 3);

  function safeUrl(u) {
    if (!u || typeof u !== 'string') return '';
    try {
      const parsed = new URL(u, location.href);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? u : '';
    } catch { return ''; }
  }

  function safeThumb(t) {
    if (!t || typeof t !== 'string') return '';
    const s = t.trim();
    if (!s) return '';
    if (!/^[a-z][a-z0-9+.-]*:/i.test(s) && !s.startsWith('//')) return s;
    return safeUrl(s);
  }

  function highlight(text, q) {
    const raw = String(text ?? '');
    const tokens = [...new Set((q ?? '').trim().split(/\s+/).filter(Boolean))].sort((a, b) => b.length - a.length);
    if (!tokens.length) return escapeHTML(raw);
    const re = new RegExp(tokens.map(escapeRe).join('|'), 'ig');
    let out = '', last = 0;
    for (const m of raw.matchAll(re)) {
      out += escapeHTML(raw.slice(last, m.index)) + `<mark>${escapeHTML(m[0])}</mark>`;
      last = m.index + m[0].length;
    }
    return out + escapeHTML(raw.slice(last));
  }

  function timeAgo(iso) {
    if (!iso) return '';
    const ts = Schema.tsOf(iso);
    if (!ts) return '';
    const s = Math.max(0, (Date.now() - ts) / 1000);
    for (const [u, sec] of [['y', 31536000], ['mo', 2592000], ['w', 604800], ['d', 86400], ['h', 3600], ['m', 60]]) {
      if (s >= sec) return `${Math.floor(s / sec)}${u} ago`;
    }
    return 'just now';
  }

  function initials(name) {
    const s = name ?? '';
    const words = s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
    return (words.length > 1 ? words[0][0] + words[1][0] : s.slice(0, 2)).toUpperCase();
  }

  const deployCls = (s) => (s === 'Live' ? 'live' : s === 'In progress' ? 'wip' : 'idle');

  function getScopedProjects() {
    const list = repo.getProjects({ includeHidden: false, includeArchived: true });
    for (const p of list) p._health = evaluateProjectHealth(p);
    return list;
  }

  function filterByArchive(list) {
    if (state.archive === 'archived') return list.filter((p) => p.archived);
    if (state.archive === 'active') return list.filter((p) => !p.archived);
    return list;
  }

  function matches(p, { ignore } = {}) {
    const category = p.category || p.type || 'Other';
    const deployStatus = p.deployStatus || 'Completed';
    if (ignore !== 'type' && state.type !== 'All' && category !== state.type && p.type !== state.type) return false;
    if (ignore !== 'status' && state.status !== 'All' && deployStatus !== state.status) return false;
    if (ignore !== 'monStatus' && state.monStatus !== 'All' && p.status !== state.monStatus) return false;
    if (ignore !== 'health' && state.health !== 'All') {
      const h = p._health?.health || 'Healthy';
      if (state.health === 'At Risk') {
        if (h !== 'At Risk' && h !== 'Critical') return false;
      } else if (h !== state.health) return false;
    }
    if (state.q) {
      const hay = norm([p.name, p.id, p.description, p.owner, category, p.status, deployStatus, ...(p.tech ?? []), ...(p.tags ?? [])].join(' '));
      if (!norm(state.q).split(/\s+/).every((w) => hay.includes(w))) return false;
    }
    return true;
  }

  function sorted(list) {
    const by = {
      updated: (a, b) => Schema.tsOf(b.updated) - Schema.tsOf(a.updated),
      deadline: (a, b) => {
        const ad = a.deadline || '9999-12-31';
        const bd = b.deadline || '9999-12-31';
        return ad.localeCompare(bd) || Schema.tsOf(b.updated) - Schema.tsOf(a.updated);
      },
      progress: (a, b) => (b.progress ?? 0) - (a.progress ?? 0) || Schema.tsOf(b.updated) - Schema.tsOf(a.updated),
      priority: (a, b) => (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9) || Schema.tsOf(b.updated) - Schema.tsOf(a.updated),
      name: (a, b) => (a.name ?? '').localeCompare(b.name ?? ''),
      status: (a, b) => (DEPLOY_RANK[a.deployStatus] ?? 9) - (DEPLOY_RANK[b.deployStatus] ?? 9) || Schema.tsOf(b.updated) - Schema.tsOf(a.updated),
    }[state.sort] ?? (() => 0);
    return [...list].sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || by(a, b));
  }

  const deployCounts = (list) => ({
    All: list.length,
    Live: list.filter((p) => p.deployStatus === 'Live').length,
    Completed: list.filter((p) => p.deployStatus === 'Completed').length,
    'In progress': list.filter((p) => p.deployStatus === 'In progress').length,
  });

  // ---------- URL & Navigation ----------
  function syncURL(push = false) {
    const p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.type !== 'All') p.set('type', state.type);
    if (state.status !== 'All') p.set('status', state.status);
    if (state.monStatus !== 'All') p.set('monStatus', state.monStatus);
    if (state.health !== 'All') p.set('health', state.health);
    if (state.archive !== 'active') p.set('archive', state.archive);
    if (state.sort !== 'updated') p.set('sort', state.sort);
    if (state.view !== 'overview') p.set('view', state.view);
    if (state.view === 'project' && state.projectId) {
      p.set('id', state.projectId);
      if (state.projectTab && state.projectTab !== 'overview') p.set('tab', state.projectTab);
    }
    if (state.page > 1) p.set('page', String(state.page));
    if (state.activityType !== 'All') p.set('act', state.activityType);
    if (state.timelineRange) p.set('range', String(state.timelineRange));
    if (state.taskStatus !== 'All') p.set('tStatus', state.taskStatus);
    if (state.taskPriority !== 'All') p.set('tPrio', state.taskPriority);
    if (state.taskProject !== 'All') p.set('tProj', state.taskProject);
    if (state.taskSort !== 'dueDate') p.set('tSort', state.taskSort);
    if (state.taskLayout !== 'table') p.set('tLayout', state.taskLayout);
    if (state.projLayout !== 'grid') p.set('pLayout', state.projLayout);
    if (state.alertCat !== 'All') p.set('aCat', state.alertCat);
    const qs = p.toString();
    const nextUrl = qs ? `?${qs}` : location.pathname;
    if (nextUrl === location.search || (!qs && !location.search)) return;
    if (push) history.pushState(null, '', nextUrl);
    else history.replaceState(null, '', nextUrl);
  }

  function applyView(view, { push = true } = {}) {
    if (!VIEWS[view]) view = 'overview';
    const changed = state.view !== view;
    state.view = view;
    els.main.dataset.view = view;
    if (els.viewTasks) els.viewTasks.hidden = view !== 'tasks';
    if (els.viewTimeline) els.viewTimeline.hidden = view !== 'timeline';
    if (els.viewAlerts) els.viewAlerts.hidden = view !== 'alerts';
    if (els.viewProject) els.viewProject.hidden = view !== 'project';
    if (changed && !REDUCED) {
      els.main.classList.remove('is-swapping');
      void els.main.offsetWidth;
      els.main.classList.add('is-swapping');
    }
    const navView = view === 'project' ? 'projects' : view;
    const proj = view === 'project' ? repo.getProjectById(state.projectId) : null;
    els.crumb.textContent = proj ? proj.name : VIEWS[view];
    $$('.nav__item', els.nav).forEach((b) => {
      const active = b.dataset.view === navView;
      b.classList.toggle('is-active', active);
      active ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
    });
    closeMobileNav();
    syncURL(push);
  }

  function openProjectDetail(projectId, tab = 'overview') {
    state.projectId = projectId;
    state.projectTab = tab;
    applyView('project', { push: true });
    render();
    window.scrollTo({ top: 0, behavior: REDUCED ? 'auto' : 'smooth' });
  }

  // ---------- Animations ----------
  function pulseSwap(el) {
    if (REDUCED || !el) return;
    el.classList.remove('is-swapping');
    void el.offsetWidth;
    el.classList.add('is-swapping');
  }
  function animateCount(el, target, suffix = '', dur = 460) {
    if (REDUCED) { el.textContent = `${target}${suffix}`; return; }
    const t0 = performance.now();
    let id = 0;
    const step = (now) => {
      countFrames.delete(id);
      const p = Math.min(1, (now - t0) / dur);
      el.textContent = `${Math.round(target * easeOut(p))}${suffix}`;
      if (p < 1) { id = requestAnimationFrame(step); countFrames.add(id); }
    };
    id = requestAnimationFrame(step);
    countFrames.add(id);
  }
  const CIRC = 2 * Math.PI * 38;
  function applyDonut(parts, progress = 1) {
    let offset = 0;
    parts.forEach((f, i) => {
      const seg = els.segs[i];
      if (!seg) return;
      seg.style.strokeDasharray = `${(f * CIRC * progress).toFixed(2)} ${CIRC.toFixed(2)}`;
      seg.style.strokeDashoffset = `${(-offset * CIRC).toFixed(2)}`;
      offset += f;
    });
  }
  function animateDonut(parts) {
    cancelAnimationFrame(donutFrame);
    if (REDUCED) { applyDonut(parts, 1); return; }
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / 560);
      applyDonut(parts, easeOut(p));
      if (p < 1) donutFrame = requestAnimationFrame(step);
    };
    donutFrame = requestAnimationFrame(step);
  }

  // ---------- Render: KPIs (10 required overview metrics) ----------
  function renderKpis(animate, stats, dCounts) {
    for (const id of countFrames) cancelAnimationFrame(id);
    countFrames.clear();
    clearTimeout(kpiSettleTimer);

    const totalP = stats.totalProjects || 1;
    const totalT = stats.totalTasks || 1;
    const defs = [
      { action: 'all', cls: 'all', label: 'Total projects', tag: 'workspace', val: stats.totalProjects, pct: 100, icon: 'i-layer' },
      { action: 'active', cls: 'info', label: 'Active projects', tag: 'in motion', val: stats.activeProjects, pct: Math.round((stats.activeProjects / totalP) * 100), icon: 'i-code' },
      { action: 'completed_proj', cls: 'live', label: 'Completed projects', tag: 'shipped', val: stats.completedProjects, pct: Math.round((stats.completedProjects / totalP) * 100), icon: 'i-check' },
      { action: 'on_hold', cls: 'idle', label: 'Projects on hold', tag: 'paused', val: stats.onHoldProjects, pct: Math.round((stats.onHoldProjects / totalP) * 100), icon: 'i-archive' },
      { action: 'at_risk', cls: 'risk', label: 'Projects at risk', tag: 'needs focus', val: stats.atRiskProjects, pct: Math.round((stats.atRiskProjects / totalP) * 100), icon: 'i-alert' },
      { action: 'overdue_proj', cls: 'danger', label: 'Overdue projects', tag: 'past deadline', val: stats.overdueProjects, pct: Math.round((stats.overdueProjects / totalP) * 100), icon: 'i-flag' },
      { action: 'tasks_all', cls: 'info', label: 'Total tasks', tag: 'all projects', val: stats.totalTasks, pct: 100, icon: 'i-task' },
      { action: 'tasks_done', cls: 'live', label: 'Completed tasks', tag: 'finished', val: stats.completedTasks, pct: Math.round((stats.completedTasks / totalT) * 100), icon: 'i-check' },
      { action: 'tasks_pending', cls: 'wip', label: 'Pending tasks', tag: 'remaining', val: stats.pendingTasks, pct: Math.round((stats.pendingTasks / totalT) * 100), icon: 'i-clock' },
      { action: 'completion_pct', cls: 'live', label: 'Overall completion', tag: 'progress', val: stats.overallCompletion, suffix: '%', pct: stats.overallCompletion, icon: 'i-chart' },
    ];

    els.kpis.innerHTML = defs.map((k, i) => `
      <button class="kpi kpi--${k.cls}" type="button" style="--i:${i}" data-kpi-action="${k.action}">
        <span class="kpi__top"><span class="kpi__icon"><svg aria-hidden="true"><use href="#${k.icon}" /></svg></span><span class="kpi__tag">${k.tag}</span></span>
        <strong class="kpi__value" data-count="${k.val}" data-suffix="${k.suffix || ''}">${animate && !REDUCED ? 0 : k.val}${k.suffix || ''}</strong>
        <span class="kpi__label">${k.label}</span>
        <span class="kpi__track"><span class="kpi__fill" data-w="${k.pct}%" style="width:${animate && !REDUCED ? 0 : k.pct + '%'}"></span></span>
      </button>`).join('');

    if (animate && !REDUCED) {
      els.kpis.classList.remove('is-settled');
      $$('.kpi__value', els.kpis).forEach((el, i) => animateCount(el, +el.dataset.count, el.dataset.suffix || '', 420 + i * 35));
      requestAnimationFrame(() => requestAnimationFrame(() => $$('.kpi__fill', els.kpis).forEach((f) => { f.style.width = f.dataset.w; })));
      kpiSettleTimer = setTimeout(() => els.kpis.classList.add('is-settled'), 720);
    } else {
      els.kpis.classList.add('is-settled');
    }

    // Quick filters & Pipeline counts
    $$('[data-count]', els.quick).forEach((el) => { el.textContent = dCounts[el.dataset.count] ?? 0; });
    if (els.quickRiskCount) els.quickRiskCount.textContent = stats.atRiskProjects;
    $$('.quick__item[data-status]', els.quick).forEach((b) => b.setAttribute('aria-pressed', String(state.status === b.dataset.status)));
    const riskQuick = $('.quick__item[data-health="At Risk"]', els.quick);
    if (riskQuick) riskQuick.setAttribute('aria-pressed', String(state.health === 'At Risk'));

    $$('[data-count]', els.flow).forEach((el) => { el.textContent = dCounts[el.dataset.count] ?? 0; });
    $$('[data-pct]', els.flow).forEach((el) => {
      const k = el.dataset.pct;
      el.textContent = dCounts.All ? `${Math.round(((dCounts[k] ?? 0) / dCounts.All) * 100)}%` : '0%';
    });
    if (els.flowBar) {
      $$('[data-seg]', els.flowBar).forEach((el) => {
        const k = el.dataset.seg;
        el.style.width = dCounts.All ? `${((dCounts[k] ?? 0) / dCounts.All) * 100}%` : '0%';
      });
    }
    $$('.flow-node', els.flow).forEach((b) => b.setAttribute('aria-pressed', String(state.status === b.dataset.status)));
    if (els.statusFilters) {
      $$('[data-count]', els.statusFilters).forEach((el) => { el.textContent = dCounts[el.dataset.count] ?? 0; });
      $$('.chip', els.statusFilters).forEach((b) => b.setAttribute('aria-pressed', String(state.status === b.dataset.status)));
    }
  }

  // ---------- Render: Analytics & Charts ----------
  function renderAnalytics(animate, visible, stats) {
    const emptyAnalytics = state.view === 'analytics' && visible.length === 0;
    if (els.analyticsEmpty) els.analyticsEmpty.hidden = !emptyAnalytics;
    const analyticsSection = $('.analytics');
    if (analyticsSection) analyticsSection.hidden = emptyAnalytics;

    const total = visible.length || 1;
    els.donutTotal.textContent = visible.length;
    els.donut.dataset.empty = visible.length === 0 ? 'true' : 'false';

    // 4-segment monitoring donut: On Track/Completed (live), In Progress/Planning/Not Started (wip), At Risk/Delayed (risk), On Hold/Cancelled (idle)
    const sm = stats.statusMap;
    const gDone = (sm['On Track'] || 0) + (sm['Completed'] || 0);
    const gWip = (sm['In Progress'] || 0) + (sm['Planning'] || 0) + (sm['Not Started'] || 0);
    const gRisk = (sm['At Risk'] || 0) + (sm['Delayed'] || 0);
    const gIdle = (sm['On Hold'] || 0) + (sm['Cancelled'] || 0);
    const parts = [gDone / total, gWip / total, gRisk / total, gIdle / total];
    animate && !REDUCED ? animateDonut(parts) : applyDonut(parts, 1);

    const legendRows = [
      { cls: 'live', label: 'On Track / Completed', n: gDone },
      { cls: 'wip', label: 'In Progress / Planning', n: gWip },
      { cls: 'critical', label: 'At Risk / Delayed', n: gRisk },
      { cls: 'idle', label: 'On Hold / Cancelled', n: gIdle },
    ];
    els.legend.innerHTML = legendRows.map((r) => `<li><span class="dot dot--${r.cls}"></span>${r.label}<b>${r.n}</b></li>`).join('');

    renderHealthChart(els.healthChart, stats.healthMap, visible.length);
    renderTaskCompletionChart(els.taskCompletionChart, stats);
    renderProjectProgressList(els.progressBars, visible);
    renderAllStatusChart(els.allStatusBars, stats.statusMap, visible.length);
    renderTeamWorkloadChart(els.workloadBars, visible);

    // Top technologies
    const tech = new Map();
    for (const p of visible) for (const t of p.tech ?? []) tech.set(t, (tech.get(t) ?? 0) + 1);
    const top = [...tech].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 7);
    const max = top[0]?.[1] || 1;
    els.bars.innerHTML = top.length
      ? top.map(([name, n]) =>
          `<li><div class="bar__top"><span class="bar__name">${escapeHTML(name)}</span><span class="bar__n">${n}</span></div>
           <div class="bar__track"><span class="bar__fill" data-w="${Math.round((n / max) * 100)}%" style="width:${animate && !REDUCED ? 0 : Math.round((n / max) * 100) + '%'}"></span></div></li>`).join('')
      : '<li class="muted-note">No technologies match current filters.</li>';
    if (animate && !REDUCED) {
      requestAnimationFrame(() => requestAnimationFrame(() => $$('.bar__fill', els.bars).forEach((f) => { f.style.width = f.dataset.w; })));
    }

    // Recent Activity Timeline
    const visibleIds = new Set(visible.map((p) => p.id));
    const actFilter = state.activityType;
    if (els.activityTypeFilter) els.activityTypeFilter.value = actFilter;
    const activities = repo.getActivities()
      .filter((a) => (!visible.length || visibleIds.has(a.projectId) || !repo.getProjectById(a.projectId)))
      .filter((a) => actFilter === 'All' || a.type === actFilter);
    const sliceLimit = state.view === 'activity' ? 80 : 8;
    const shownActs = activities.slice(0, sliceLimit);
    els.timeline.innerHTML = shownActs.length
      ? shownActs.map((a) => {
          const exists = Boolean(repo.getProjectById(a.projectId));
          const label = Schema.ACTIVITY_LABELS[a.type] || 'Activity';
          return `<li>
            ${exists
              ? `<button class="timeline__btn js-open-project" type="button" data-project-id="${escapeHTML(a.projectId)}">${escapeHTML(a.summary)}</button>`
              : `<span>${escapeHTML(a.summary)}</span>`}
            <small>${escapeHTML(label)} · ${timeAgo(a.timestamp) || 'recent'}${a.detail ? ` · ${escapeHTML(a.detail)}` : ''}</small>
          </li>`;
        }).join('')
      : '<li class="muted-note">No recorded activity matches those filters.</li>';

    // Compact Gantt Overview
    renderGanttTimeline(els.timelineOverview, visible, { compact: true });
  }

  // ---------- Render: Project Cards & Filters ----------
  function renderTypeChips(scopedProjects) {
    const visible = scopedProjects.filter((p) => matches(p, { ignore: 'type' }));
    const counts = new Map();
    for (const p of visible) { const c = p.category || p.type || 'Other'; counts.set(c, (counts.get(c) ?? 0) + 1); }
    const allCats = [...new Set(scopedProjects.map((p) => p.category || p.type || 'Other'))].sort();
    const chips = [['All', visible.length], ...allCats.map((c) => [c, counts.get(c) ?? 0])];
    els.types.innerHTML = chips.map(([c, n]) =>
      `<button class="chip" type="button" data-type="${escapeHTML(c)}" aria-pressed="${state.type === c}">${escapeHTML(c)} <span class="chip__n">${n}</span></button>`).join('');
  }

  function renderSubnav(scopedProjects) {
    const cats = [...new Set(scopedProjects.map((p) => p.category || p.type || 'Other'))].sort();
    els.subnav.innerHTML = [['All', 'All categories'], ...cats.map((c) => [c, c])]
      .map(([value, label]) => `<li><button class="subnav__item" type="button" data-type="${escapeHTML(value)}">${escapeHTML(label)}</button></li>`).join('');
    $$('.subnav__item', els.subnav).forEach((b) => b.classList.toggle('is-active', b.dataset.type === state.type));
  }

  function card(p, i) {
    const node = els.tpl.content.firstElementChild.cloneNode(true);
    const h = p._health || evaluateProjectHealth(p);
    node.style.setProperty('--i', i);
    node.dataset.projectId = p.id;
    node.querySelector('.card__art span').textContent = initials(p.name);

    const media = node.querySelector('.card__media');
    media.addEventListener('click', () => openProjectDetail(p.id));

    const img = node.querySelector('img');
    const thumb = safeThumb(p.thumbnail);
    if (thumb) {
      const isLocalPng = !/^https?:/i.test(thumb) && /\.png(?=$|\?)/i.test(thumb);
      const webp = isLocalPng ? thumb.replace(/\.png(?=$|\?)/i, '.webp') : thumb;
      img.addEventListener('error', () => {
        if (img.dataset.fallback !== 'png' && webp !== thumb) { img.dataset.fallback = 'png'; img.src = thumb; }
        else node.classList.add('card--noimg');
      });
      img.src = webp;
      img.alt = `Screenshot of ${p.name}`;
    } else {
      node.classList.add('card--noimg');
    }

    const status = node.querySelector('.status');
    status.textContent = p.deployStatus;
    status.classList.add(`status--${deployCls(p.deployStatus)}`);

    const hb = node.querySelector('.health-badge');
    hb.textContent = h.health;
    hb.classList.add(`health-badge--${h.cls}`);
    if (h.reasons.length) hb.title = h.reasons.map((r) => r.message).join(' | ');

    const openBtn = node.querySelector('.js-open-detail');
    openBtn.addEventListener('click', () => openProjectDetail(p.id));
    node.querySelector('.card__title').innerHTML = highlight(p.name, state.q);
    node.querySelector('.card__type').textContent = p.category || p.type;
    node.querySelector('.card__desc').innerHTML = highlight(p.description, state.q);

    // Monitoring block inside card
    node.querySelector('.card__mon-status').textContent = `${p.status} · ${p.priority}`;
    node.querySelector('.card__pct').textContent = `${p.progress}%`;
    const fill = node.querySelector('.card__progress-fill');
    fill.style.width = `${p.progress}%`;
    fill.classList.add(`card__progress-fill--${h.cls}`);
    const totalT = p.tasks.length;
    const doneT = p.tasks.filter((t) => t.status === 'Completed').length;
    node.querySelector('.js-card-tasks').textContent = totalT ? `${doneT}/${totalT} tasks` : `${p.milestones.length} milestones`;
    const dlEl = node.querySelector('.js-card-deadline');
    dlEl.textContent = p.deadline ? `Due ${p.deadline}` : 'No deadline';
    if (h.isOverdue) dlEl.classList.add('overdue-text');

    const badges = [...new Set([...(p.tech || []), ...(p.tags || [])])];
    const max = 5;
    node.querySelector('.badges').innerHTML =
      (p.isDemoData ? '<li class="badge badge--demo">Demo</li>' : '') +
      badges.slice(0, max).map((t) => `<li class="badge">${highlight(t, state.q)}</li>`).join('') +
      (badges.length > max ? `<li class="badge badge--more" title="${escapeHTML(badges.slice(max).join(', '))}">+${badges.length - max}</li>` : '');

    const updated = node.querySelector('.card__updated');
    const ago = timeAgo(p.updated);
    if (ago) {
      updated.innerHTML = `<span class="lbl">Updated </span>${ago}`;
      updated.title = new Date(p.updated).toLocaleString();
    }

    node.querySelector('.js-detail-btn').addEventListener('click', () => openProjectDetail(p.id));

    const ghUrl = safeUrl(p.github);
    const gh = node.querySelector('.js-github');
    if (ghUrl) { gh.href = ghUrl; gh.setAttribute('aria-label', `${p.name} on GitHub`); }
    else { gh.removeAttribute('href'); gh.setAttribute('aria-disabled', 'true'); gh.tabIndex = -1; gh.querySelector('span').textContent = p.private ? 'Private' : 'No repo'; }

    const liveUrl = safeUrl(p.live);
    const visit = node.querySelector('.js-visit');
    if (liveUrl) { visit.href = liveUrl; visit.setAttribute('aria-label', `Visit ${p.name}`); visit.title = liveUrl; }
    else { visit.removeAttribute('href'); visit.setAttribute('aria-disabled', 'true'); visit.tabIndex = -1; visit.querySelector('span').textContent = 'Offline'; visit.querySelector('svg').remove(); }

    return node;
  }

  function pageTokens(current, total) {
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    const pages = new Set([1, total, current - 1, current, current + 1]);
    const sortedPages = [...pages].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
    const out = [];
    for (let i = 0; i < sortedPages.length; i++) {
      if (i > 0 && sortedPages[i] - sortedPages[i - 1] > 1) out.push('…');
      out.push(sortedPages[i]);
    }
    return out;
  }

  function renderPagination(totalItems, totalPages) {
    if (totalItems === 0 || totalPages <= 1) {
      els.pagination.hidden = true;
      els.pagination.innerHTML = '';
      return;
    }
    const btns = pageTokens(state.page, totalPages).map((item) => {
      if (item === '…') return '<span class="pagination__dots" aria-hidden="true">…</span>';
      const active = item === state.page;
      return `<button class="page-btn${active ? ' is-active' : ''}" type="button" data-page="${item}"${active ? ' aria-current="page"' : ''} aria-label="Page ${item}">${item}</button>`;
    }).join('');
    els.pagination.innerHTML = `
      <span class="pagination__info">Page <strong>${state.page}</strong> of ${totalPages}</span>
      <div class="pagination__controls">
        <button class="page-btn page-btn--prev" type="button" data-page="${state.page - 1}"${state.page <= 1 ? ' disabled' : ''} aria-label="Previous page"><svg aria-hidden="true"><use href="#i-chevron" /></svg><span>Prev</span></button>
        ${btns}
        <button class="page-btn page-btn--next" type="button" data-page="${state.page + 1}"${state.page >= totalPages ? ' disabled' : ''} aria-label="Next page"><span>Next</span><svg aria-hidden="true"><use href="#i-chevron" /></svg></button>
      </div>`;
    els.pagination.hidden = false;
  }

  // ---------- Render: Dedicated Views ----------
  function renderTasksView(scopedProjects) {
    const today = todayStr();
    const allTasks = [];
    for (const p of scopedProjects) {
      for (const t of p.tasks || []) {
        allTasks.push({ ...t, projectName: p.name, projectArchived: p.archived });
      }
    }

    const filtered = allTasks.filter((t) => {
      if (state.taskStatus === 'Overdue') {
        if (t.status === 'Completed' || !t.dueDate || t.dueDate >= today) return false;
      } else if (state.taskStatus !== 'All' && t.status !== state.taskStatus) return false;
      if (state.taskPriority !== 'All' && t.priority !== state.taskPriority) return false;
      if (state.taskProject !== 'All' && t.projectId !== state.taskProject) return false;
      if (state.q) {
        const hay = norm([t.title, t.description, t.assignee, t.projectName, t.status, t.priority, ...(t.tags || [])].join(' '));
        if (!norm(state.q).split(/\s+/).every((w) => hay.includes(w))) return false;
      }
      return true;
    }).sort((a, b) => {
      if (state.taskSort === 'priority') return (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9);
      if (state.taskSort === 'status') return a.status.localeCompare(b.status);
      if (state.taskSort === 'title') return a.title.localeCompare(b.title);
      if (state.taskSort === 'created') return (b.createdDate || '').localeCompare(a.createdDate || '');
      return (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31');
    });

    const projOptions = scopedProjects
      .map((p) => `<option value="${escapeHTML(p.id)}"${state.taskProject === p.id ? ' selected' : ''}>${escapeHTML(p.name)}</option>`)
      .join('');

    const statusOptions = ['All', ...Schema.TASK_STATUSES, 'Overdue']
      .map((s) => `<option value="${escapeHTML(s)}"${state.taskStatus === s ? ' selected' : ''}>${escapeHTML(s)}</option>`)
      .join('');

    const prioOptions = ['All', ...Schema.PRIORITIES]
      .map((p) => `<option value="${escapeHTML(p)}"${state.taskPriority === p ? ' selected' : ''}>${escapeHTML(p)}</option>`)
      .join('');

    const rowsHtml = filtered.map((t) => {
      const isOverdue = t.status !== 'Completed' && t.dueDate && t.dueDate < today;
      const proj = scopedProjects.find((p) => p.id === t.projectId);
      const depTitles = (t.dependencies || [])
        .map((did) => proj?.tasks.find((x) => x.id === did)?.title)
        .filter(Boolean);
      const statusSel = Schema.TASK_STATUSES
        .map((s) => `<option value="${escapeHTML(s)}"${t.status === s ? ' selected' : ''}>${escapeHTML(s)}</option>`)
        .join('');
      return `<tr>
        <td>
          <div class="task-title-cell">
            <strong>${highlight(t.title, state.q)}</strong>
            ${t.description ? `<small>${escapeHTML(t.description)}</small>` : ''}
            ${depTitles.length ? `<small>Depends on: ${escapeHTML(depTitles.join(', '))}</small>` : ''}
          </div>
        </td>
        <td><button class="link-btn js-open-project" type="button" data-project-id="${escapeHTML(t.projectId)}">${escapeHTML(t.projectName)}</button></td>
        <td>${escapeHTML(t.assignee)}</td>
        <td><span class="prio-pill prio-pill--${escapeHTML(t.priority)}">${escapeHTML(t.priority)}</span></td>
        <td>
          <select class="select-sm js-task-status" data-project-id="${escapeHTML(t.projectId)}" data-task-id="${escapeHTML(t.id)}" aria-label="Change status for ${escapeHTML(t.title)}">
            ${statusSel}
          </select>
        </td>
        <td class="${isOverdue ? 'overdue-text' : ''}">${escapeHTML(t.dueDate || '—')}${isOverdue ? ' (Late)' : ''}</td>
        <td>
          <div class="card__actions">
            <button class="btn btn--ghost btn--sm js-edit-task" type="button" data-project-id="${escapeHTML(t.projectId)}" data-task-id="${escapeHTML(t.id)}">Edit</button>
            <button class="btn btn--ghost btn--sm js-del-task" type="button" data-project-id="${escapeHTML(t.projectId)}" data-task-id="${escapeHTML(t.id)}">Delete</button>
          </div>
        </td>
      </tr>`;
    }).join('');

    const boardHtml = Schema.TASK_STATUSES.map((colStatus) => {
      const colTasks = filtered.filter((t) => t.status === colStatus);
      return `<div class="kanban__col">
        <div class="kanban__head"><span>${escapeHTML(colStatus)}</span><span class="badge">${colTasks.length}</span></div>
        <div class="kanban__cards">
          ${colTasks.length ? colTasks.map((t) => {
            const isOverdue = t.status !== 'Completed' && t.dueDate && t.dueDate < today;
            const statusSel = Schema.TASK_STATUSES
              .map((s) => `<option value="${escapeHTML(s)}"${t.status === s ? ' selected' : ''}>${escapeHTML(s)}</option>`)
              .join('');
            return `<article class="kanban__card">
              <div class="kanban__card-title">${highlight(t.title, state.q)}</div>
              <div class="kanban__card-meta">
                <button class="link-btn js-open-project" type="button" data-project-id="${escapeHTML(t.projectId)}">${escapeHTML(t.projectName)}</button>
                <span class="prio-pill prio-pill--${escapeHTML(t.priority)}">${escapeHTML(t.priority)}</span>
              </div>
              <div class="kanban__card-meta">
                <span>${escapeHTML(t.assignee)}</span>
                <span class="${isOverdue ? 'overdue-text' : ''}">${escapeHTML(t.dueDate || 'No due date')}</span>
              </div>
              <div class="kanban__card-foot">
                <select class="select-sm js-task-status" data-project-id="${escapeHTML(t.projectId)}" data-task-id="${escapeHTML(t.id)}" aria-label="Move ${escapeHTML(t.title)}">${statusSel}</select>
                <button class="btn btn--ghost btn--sm js-edit-task" type="button" data-project-id="${escapeHTML(t.projectId)}" data-task-id="${escapeHTML(t.id)}">Edit</button>
              </div>
            </article>`;
          }).join('') : '<span class="muted-note">Empty</span>'}
        </div>
      </div>`;
    }).join('');

    els.viewTasks.innerHTML = `
      <div class="view-head">
        <div>
          <h1>Task Management</h1>
          <p>${allTasks.length} total tasks across ${scopedProjects.length} projects · ${filtered.length} shown</p>
        </div>
        <div class="toolbar">
          <div class="seg-toggle" role="group" aria-label="Task layout">
            <button class="seg-toggle__btn${state.taskLayout === 'table' ? ' is-active' : ''}" type="button" data-task-layout="table" aria-pressed="${state.taskLayout === 'table'}">Table</button>
            <button class="seg-toggle__btn${state.taskLayout === 'board' ? ' is-active' : ''}" type="button" data-task-layout="board" aria-pressed="${state.taskLayout === 'board'}">Board</button>
          </div>
          <label class="sort"><span>Status</span><select id="t-filter-status">${statusOptions}</select></label>
          <label class="sort"><span>Priority</span><select id="t-filter-prio">${prioOptions}</select></label>
          <label class="sort"><span>Project</span><select id="t-filter-proj"><option value="All">All projects</option>${projOptions}</select></label>
          <label class="sort"><span>Sort</span><select id="t-sort">
            <option value="dueDate"${state.taskSort === 'dueDate' ? ' selected' : ''}>Due date</option>
            <option value="priority"${state.taskSort === 'priority' ? ' selected' : ''}>Priority</option>
            <option value="status"${state.taskSort === 'status' ? ' selected' : ''}>Status</option>
            <option value="title"${state.taskSort === 'title' ? ' selected' : ''}>Title A–Z</option>
            <option value="created"${state.taskSort === 'created' ? ' selected' : ''}>Newest</option>
          </select></label>
          <button class="btn btn--primary btn--sm" id="btn-add-task-global" type="button"><svg aria-hidden="true"><use href="#i-plus" /></svg><span>Add task</span></button>
        </div>
      </div>
      ${filtered.length ? (state.taskLayout === 'board'
        ? `<div class="kanban">${boardHtml}</div>`
        : `<div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Task</th><th>Project</th><th>Assignee</th><th>Priority</th><th>Status</th><th>Due Date</th><th>Actions</th></tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>`) : `
        <div class="empty">
          <span class="empty__icon"><svg aria-hidden="true"><use href="#i-task" /></svg></span>
          <p>No tasks match the current filters.</p>
          <button class="btn btn--primary" id="btn-clear-task-filters" type="button">Reset task filters</button>
        </div>`}`;

    $$('[data-task-layout]', els.viewTasks).forEach((b) => b.addEventListener('click', () => { state.taskLayout = b.dataset.taskLayout; render(); }));

    $('#t-filter-status')?.addEventListener('change', (e) => { state.taskStatus = e.target.value; render(); });
    $('#t-filter-prio')?.addEventListener('change', (e) => { state.taskPriority = e.target.value; render(); });
    $('#t-filter-proj')?.addEventListener('change', (e) => { state.taskProject = e.target.value; render(); });
    $('#t-sort')?.addEventListener('change', (e) => { state.taskSort = e.target.value; render(); });
    $('#btn-add-task-global')?.addEventListener('click', () => openTaskModal(state.taskProject !== 'All' ? state.taskProject : (scopedProjects[0]?.id || '')));
    $('#btn-clear-task-filters')?.addEventListener('click', () => {
      Object.assign(state, { taskStatus: 'All', taskPriority: 'All', taskProject: 'All', q: '' });
      render();
    });
  }

  function renderTimelineView(visibleProjects) {
    els.viewTimeline.innerHTML = `
      <div class="view-head">
        <div>
          <h1>Project Timeline &amp; Milestones</h1>
          <p>Visualize project durations, overlapping schedules, deadlines, delays, and milestones.</p>
        </div>
        <div class="toolbar">
          <label class="sort"><span>Window</span>
            <select id="tl-range-select" aria-label="Timeline window">
              <option value="0"${state.timelineRange === 0 ? ' selected' : ''}>All scheduled</option>
              <option value="30"${state.timelineRange === 30 ? ' selected' : ''}>±15 / 30 days</option>
              <option value="90"${state.timelineRange === 90 ? ' selected' : ''}>±45 / 90 days</option>
            </select>
          </label>
          <button class="btn btn--primary btn--sm" id="tl-new-project" type="button"><svg aria-hidden="true"><use href="#i-plus" /></svg><span>New project</span></button>
        </div>
      </div>
      <div class="panel">
        <div id="tl-gantt-full"></div>
      </div>`;
    renderGanttTimeline($('#tl-gantt-full'), visibleProjects, { compact: false, rangeDays: state.timelineRange });
    $('#tl-range-select')?.addEventListener('change', (e) => { state.timelineRange = Number(e.target.value) || 0; render(); });
    $('#tl-new-project')?.addEventListener('click', () => openProjectModal());
  }

  function renderAlertsView(alerts) {
    const categories = ['All', 'Delayed Project', 'Project At Risk', 'Overdue Task', 'Upcoming Deadline', 'Completed Milestone', 'Recently Updated'];
    const filtered = alerts.filter((a) => {
      if (state.alertCat !== 'All' && a.category !== state.alertCat) return false;
      if (state.q) {
        const hay = norm(`${a.title} ${a.message} ${a.projectName} ${a.category}`);
        if (!norm(state.q).split(/\s+/).every((w) => hay.includes(w))) return false;
      }
      return true;
    });
    const unack = alerts.filter((a) => !a.acknowledged).length;

    els.viewAlerts.innerHTML = `
      <div class="view-head">
        <div>
          <h1>Monitoring &amp; Alerts</h1>
          <p>${unack} active unread · ${alerts.length} total monitoring signals</p>
        </div>
        <div class="toolbar">
          <label class="sort"><span>Category</span>
            <select id="alert-cat-filter">${categories.map((c) => `<option value="${escapeHTML(c)}"${state.alertCat === c ? ' selected' : ''}>${escapeHTML(c)}</option>`).join('')}</select>
          </label>
          <button class="btn btn--ghost btn--sm" id="btn-show-health-rules" type="button">Health rules</button>
          <button class="btn btn--ghost btn--sm" id="btn-reset-acks" type="button">Restore acknowledged</button>
        </div>
      </div>
      <div class="alert-list">
        ${filtered.length ? filtered.map((a) => `
          <article class="alert-item alert-item--${a.severity}${a.acknowledged ? ' is-ack' : ''}">
            <div class="alert-item__copy">
              <div class="alert-item__meta">
                <span class="health-pill health-pill--${a.severity === 'critical' ? 'critical' : a.severity === 'warning' ? 'risk' : a.severity === 'success' ? 'healthy' : 'paused'}">${escapeHTML(a.category)}</span>
                <span>${escapeHTML(a.projectName)}</span>
                <span>${escapeHTML(a.date)}</span>
              </div>
              <strong>${escapeHTML(a.title)}</strong>
              <p>${escapeHTML(a.message)}</p>
            </div>
            <div class="alert-item__actions">
              <button class="btn btn--primary btn--sm js-alert-open" type="button" data-project-id="${escapeHTML(a.projectId)}" data-tab="${escapeHTML(a.targetTab || 'overview')}">Inspect</button>
              ${!a.acknowledged ? `<button class="btn btn--ghost btn--sm js-alert-ack" type="button" data-alert-id="${escapeHTML(a.id)}">Acknowledge</button>` : '<span class="muted-note">Ack</span>'}
            </div>
          </article>`).join('') : '<div class="empty-inline">No alerts match the selected filter.</div>'}
      </div>`;

    $('#alert-cat-filter')?.addEventListener('change', (e) => { state.alertCat = e.target.value; render(); });
    $('#btn-show-health-rules')?.addEventListener('click', openHealthRulesModal);
    $('#btn-reset-acks')?.addEventListener('click', () => { repo.clearAcknowledgedAlerts(); refreshFromRepo(); });
  }

  function renderProjectDetailView() {
    const p = repo.getProjectById(state.projectId);
    if (!p) {
      els.viewProject.innerHTML = `
        <div class="empty">
          <p>Project not found or was deleted.</p>
          <button class="btn btn--primary" id="btn-back-projects" type="button">Back to projects</button>
        </div>`;
      $('#btn-back-projects')?.addEventListener('click', () => { applyView('projects'); render(); });
      return;
    }

    p._health = evaluateProjectHealth(p);
    const h = p._health;
    const today = todayStr();
    const tabs = [
      ['overview', 'Overview'],
      ['tasks', `Tasks (${p.tasks.length})`],
      ['milestones', `Milestones (${p.milestones.length})`],
      ['timeline', 'Timeline'],
      ['team', `Team (${p.teamMembers.length})`],
      ['activity', 'Activity Log'],
      ['notes', 'Notes'],
    ];
    if (!tabs.some(([k]) => k === state.projectTab)) state.projectTab = 'overview';

    const statusOptions = Schema.PROJECT_STATUSES
      .map((s) => `<option value="${escapeHTML(s)}"${p.status === s ? ' selected' : ''}>${escapeHTML(s)}</option>`)
      .join('');

    let tabBody = '';
    if (state.projectTab === 'overview') {
      const doneT = p.tasks.filter((t) => t.status === 'Completed').length;
      const doneM = p.milestones.filter((m) => m.status === 'Completed').length;
      tabBody = `
        <div class="detail-grid">
          <div class="panel">
            <div class="panel__head"><h2>Project overview &amp; progress</h2><span class="panel__meta">${p.progress}%</span></div>
            <p>${escapeHTML(p.description || 'No description provided yet.')}</p>
            <div class="card__progress-track" style="height:8px;margin:12px 0"><span class="card__progress-fill card__progress-fill--${h.cls}" style="width:${p.progress}%"></span></div>
            <div class="meta-grid">
              <div class="meta-kv"><span>Project ID</span><strong><code>${escapeHTML(p.id)}</code></strong></div>
              <div class="meta-kv"><span>Owner</span><strong>${escapeHTML(p.owner)}</strong></div>
              <div class="meta-kv"><span>Category</span><strong>${escapeHTML(p.category)}</strong></div>
              <div class="meta-kv"><span>Priority</span><strong>${escapeHTML(p.priority)}</strong></div>
              <div class="meta-kv"><span>Start date</span><strong>${escapeHTML(p.startDate || 'Not set')}</strong></div>
              <div class="meta-kv"><span>Deadline</span><strong class="${h.isOverdue ? 'overdue-text' : ''}">${escapeHTML(p.deadline || 'Not set')}</strong></div>
              <div class="meta-kv"><span>Tasks</span><strong>${doneT} / ${p.tasks.length} completed</strong></div>
              <div class="meta-kv"><span>Milestones</span><strong>${doneM} / ${p.milestones.length} completed</strong></div>
            </div>
            <div style="margin-top:14px">
              <span class="nav-label" style="margin:0 0 8px">Tags &amp; Technologies</span>
              <ul class="badges">${[...new Set([...p.tech, ...p.tags])].map((t) => `<li class="badge">${escapeHTML(t)}</li>`).join('') || '<li class="muted-note">None</li>'}</ul>
            </div>
          </div>
          <div class="panel">
            <div class="panel__head"><h2>Health evaluation (${escapeHTML(h.health)} · ${h.score}/100)</h2><button class="link-btn" id="detail-rules-btn" type="button">All rules</button></div>
            ${h.reasons.length ? `<ul class="rules-list">${h.reasons.map((r) => `<li><strong>${escapeHTML(r.severity.toUpperCase())}</strong><small>${escapeHTML(r.message)}</small></li>`).join('')}</ul>` : '<p class="muted-note">No risk flags triggered. All evaluated deadline, task, milestone, and schedule checks passed.</p>'}
            <div style="margin-top:16px">
              <label class="field-check"><input type="checkbox" id="detail-autoprogress"${p.autoProgress ? ' checked' : ''} /> Auto-calculate progress from tasks (${p.tasks.length} tasks)</label>
            </div>
          </div>
        </div>`;
    } else if (state.projectTab === 'tasks') {
      const rows = p.tasks.map((t) => {
        const late = t.status !== 'Completed' && t.dueDate && t.dueDate < today;
        const deps = (t.dependencies || []).map((id) => p.tasks.find((x) => x.id === id)?.title).filter(Boolean);
        return `<tr>
          <td><div class="task-title-cell"><strong>${escapeHTML(t.title)}</strong>${t.description ? `<small>${escapeHTML(t.description)}</small>` : ''}${deps.length ? `<small>Depends on: ${escapeHTML(deps.join(', '))}</small>` : ''}</div></td>
          <td>${escapeHTML(t.assignee)}</td>
          <td><span class="prio-pill prio-pill--${escapeHTML(t.priority)}">${escapeHTML(t.priority)}</span></td>
          <td><select class="select-sm js-task-status" data-project-id="${escapeHTML(p.id)}" data-task-id="${escapeHTML(t.id)}">${Schema.TASK_STATUSES.map((s) => `<option value="${escapeHTML(s)}"${t.status === s ? ' selected' : ''}>${escapeHTML(s)}</option>`).join('')}</select></td>
          <td class="${late ? 'overdue-text' : ''}">${escapeHTML(t.dueDate || '—')}</td>
          <td><div class="card__actions">
            <button class="btn btn--ghost btn--sm js-edit-task" type="button" data-project-id="${escapeHTML(p.id)}" data-task-id="${escapeHTML(t.id)}">Edit</button>
            <button class="btn btn--ghost btn--sm js-del-task" type="button" data-project-id="${escapeHTML(p.id)}" data-task-id="${escapeHTML(t.id)}">Delete</button>
          </div></td>
        </tr>`;
      }).join('');
      tabBody = `
        <div class="panel">
          <div class="panel__head"><h2>Project Tasks</h2><button class="btn btn--primary btn--sm" id="detail-add-task" type="button"><svg aria-hidden="true"><use href="#i-plus" /></svg><span>Add task</span></button></div>
          ${p.tasks.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Task</th><th>Assignee</th><th>Priority</th><th>Status</th><th>Due Date</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="empty-inline">No tasks yet for this project. Click "Add task" to start tracking work.</div>'}
        </div>`;
    } else if (state.projectTab === 'milestones') {
      const msHtml = p.milestones.map((m) => {
        const rel = m.relatedTaskIds.map((id) => p.tasks.find((t) => t.id === id)).filter(Boolean);
        const relDone = rel.filter((t) => t.status === 'Completed').length;
        const late = m.status !== 'Completed' && m.targetDate && m.targetDate < today;
        return `<article class="milestone-card">
          <div class="milestone-card__copy">
            <div class="detail-badges">
              <strong>${escapeHTML(m.title)}</strong>
              <span class="health-pill health-pill--${m.status === 'Completed' ? 'healthy' : late ? 'critical' : 'paused'}">${escapeHTML(late ? 'Overdue' : m.status)}</span>
            </div>
            ${m.description ? `<p>${escapeHTML(m.description)}</p>` : ''}
            <small class="muted-note">Target: ${escapeHTML(m.targetDate || 'TBD')}${m.completionDate ? ` · Completed: ${escapeHTML(m.completionDate)}` : ''} · Related tasks: ${relDone}/${rel.length}</small>
          </div>
          <div class="card__actions">
            ${m.status !== 'Completed' ? `<button class="btn btn--primary btn--sm js-ms-complete" type="button" data-ms-id="${escapeHTML(m.id)}">Mark complete</button>` : ''}
            <button class="btn btn--ghost btn--sm js-ms-edit" type="button" data-ms-id="${escapeHTML(m.id)}">Edit</button>
            <button class="btn btn--ghost btn--sm js-ms-del" type="button" data-ms-id="${escapeHTML(m.id)}">Delete</button>
          </div>
        </article>`;
      }).join('');
      tabBody = `
        <div class="panel">
          <div class="panel__head"><h2>Milestones</h2><button class="btn btn--primary btn--sm" id="detail-add-ms" type="button"><svg aria-hidden="true"><use href="#i-plus" /></svg><span>Add milestone</span></button></div>
          <div class="milestone-list">${msHtml || '<div class="empty-inline">No milestones defined yet.</div>'}</div>
        </div>`;
    } else if (state.projectTab === 'timeline') {
      tabBody = `<div class="panel"><div class="panel__head"><h2>Project Schedule &amp; Milestones Timeline</h2><span class="panel__meta">${escapeHTML(p.startDate || '?')} → ${escapeHTML(p.deadline || '?')}</span></div><div id="detail-gantt"></div></div>`;
    } else if (state.projectTab === 'team') {
      const memberRows = p.teamMembers.map((m) => {
        const assigned = p.tasks.filter((t) => norm(t.assignee) === norm(m));
        const done = assigned.filter((t) => t.status === 'Completed').length;
        return `<tr>
          <td><strong>${escapeHTML(m)}</strong>${m === p.owner ? ' <span class="badge">Owner</span>' : ''}</td>
          <td>${assigned.length}</td>
          <td>${done}</td>
          <td>${assigned.length - done}</td>
          <td>${m !== p.owner ? `<button class="btn btn--ghost btn--sm js-remove-member" type="button" data-member="${escapeHTML(m)}">Remove</button>` : '—'}</td>
        </tr>`;
      }).join('');
      tabBody = `
        <div class="panel">
          <div class="panel__head"><h2>Team &amp; Workload</h2></div>
          <div class="toolbar" style="margin-bottom:14px">
            <input id="new-member-input" type="text" placeholder="Add team member name…" style="height:36px;padding:0 12px;border-radius:var(--radius-sm);border:1px solid var(--stroke);background:var(--bg-deep);color:var(--ink)" />
            <button class="btn btn--primary btn--sm" id="btn-add-member" type="button">Add member</button>
          </div>
          <div class="table-wrap"><table class="data-table"><thead><tr><th>Member</th><th>Assigned Tasks</th><th>Completed</th><th>Pending</th><th>Action</th></tr></thead><tbody>${memberRows}</tbody></table></div>
        </div>`;
    } else if (state.projectTab === 'activity') {
      const acts = repo.getActivities(p.id);
      tabBody = `
        <div class="panel">
          <div class="panel__head"><h2>Activity Log</h2><span class="panel__meta">${acts.length} events</span></div>
          <ol class="timeline" style="max-height:none">${acts.map((a) => `<li><strong>${escapeHTML(a.summary)}</strong><small>${escapeHTML(Schema.ACTIVITY_LABELS[a.type] || 'Event')} · ${timeAgo(a.timestamp) || a.timestamp} · ${escapeHTML(a.actor || '')}</small></li>`).join('') || '<li class="muted-note">No activity recorded yet.</li>'}</ol>
        </div>`;
    } else if (state.projectTab === 'notes') {
      tabBody = `
        <div class="panel">
          <div class="panel__head"><h2>Project Notes</h2><span class="panel__meta" id="notes-status">Saved locally</span></div>
          <textarea class="notes-area" id="detail-notes-input" placeholder="Write architecture notes, blockers, links, or sprint decisions…">${escapeHTML(p.notes)}</textarea>
          <div style="display:flex;justify-content:flex-end;margin-top:12px">
            <button class="btn btn--primary btn--sm" id="btn-save-notes" type="button">Save notes</button>
          </div>
        </div>`;
    }

    const ghUrl = safeUrl(p.github);
    const liveUrl = safeUrl(p.live);
    els.viewProject.innerHTML = `
      <div class="detail-header">
        <div class="detail-header__top">
          <div class="detail-header__title">
            <div class="detail-badges">
              <button class="btn btn--ghost btn--sm" id="detail-back" type="button">← All projects</button>
              <span class="health-pill health-pill--${h.cls}">${escapeHTML(h.health)}</span>
              <span class="prio-pill prio-pill--${escapeHTML(p.priority)}">${escapeHTML(p.priority)}</span>
              ${p.archived ? '<span class="badge">Archived</span>' : ''}
              ${p.isDemoData ? '<span class="badge badge--demo">Demo data</span>' : ''}
            </div>
            <h1>${escapeHTML(p.name)}</h1>
            <small class="muted-note">ID: <code>${escapeHTML(p.id)}</code> · Owner: ${escapeHTML(p.owner)} · Updated ${timeAgo(p.updated) || 'recently'}</small>
          </div>
          <div class="detail-actions">
            <label class="sort"><span>Status</span><select id="detail-status-select">${statusOptions}</select></label>
            ${ghUrl ? `<a class="btn btn--ghost btn--sm" href="${escapeHTML(ghUrl)}" target="_blank" rel="noopener"><svg aria-hidden="true"><use href="#i-github" /></svg><span>GitHub</span></a>` : ''}
            ${liveUrl ? `<a class="btn btn--primary btn--sm" href="${escapeHTML(liveUrl)}" target="_blank" rel="noopener"><span>Visit site</span><svg aria-hidden="true"><use href="#i-arrow" /></svg></a>` : ''}
            <button class="btn btn--ghost btn--sm" id="detail-edit-btn" type="button"><svg aria-hidden="true"><use href="#i-edit" /></svg><span>Edit</span></button>
            <button class="btn btn--ghost btn--sm" id="detail-archive-btn" type="button"><svg aria-hidden="true"><use href="#i-archive" /></svg><span>${p.archived ? 'Restore' : 'Archive'}</span></button>
            <button class="btn btn--danger btn--sm" id="detail-delete-btn" type="button"><svg aria-hidden="true"><use href="#i-trash" /></svg><span>Delete</span></button>
          </div>
        </div>
        <div class="tabs" role="tablist">${tabs.map(([k, label]) => `<button class="tab-btn${state.projectTab === k ? ' is-active' : ''}" type="button" role="tab" aria-selected="${state.projectTab === k}" data-tab="${k}">${escapeHTML(label)}</button>`).join('')}</div>
      </div>
      ${tabBody}`;

    if (state.projectTab === 'timeline') renderGanttTimeline($('#detail-gantt'), [p], { singleProject: true });

    $('#detail-back')?.addEventListener('click', () => { applyView('projects'); render(); });
    $('#detail-status-select')?.addEventListener('change', (e) => { repo.updateProject(p.id, { status: e.target.value }); refreshFromRepo(); });
    $('#detail-edit-btn')?.addEventListener('click', () => openProjectModal(p));
    $('#detail-archive-btn')?.addEventListener('click', () => { repo.archiveProject(p.id, !p.archived); refreshFromRepo(); });
    $('#detail-delete-btn')?.addEventListener('click', () => openConfirmModal(`Delete "${p.name}"?`, 'This removes the project and its tasks/milestones from local monitoring.', () => {
      repo.deleteProject(p.id);
      applyView('projects');
      refreshFromRepo();
    }));
    $$('.tab-btn', els.viewProject).forEach((b) => b.addEventListener('click', () => { state.projectTab = b.dataset.tab; syncURL(); renderProjectDetailView(); }));
    $('#detail-rules-btn')?.addEventListener('click', openHealthRulesModal);
    $('#detail-autoprogress')?.addEventListener('change', (e) => {
      const checked = e.target.checked;
      const patch = { autoProgress: checked };
      if (checked && p.tasks.length) patch.progress = Schema.computeTaskProgress(p.tasks, p.progress);
      repo.updateProject(p.id, patch);
      refreshFromRepo();
    });
    $('#detail-add-task')?.addEventListener('click', () => openTaskModal(p.id));
    $('#detail-add-ms')?.addEventListener('click', () => openMilestoneModal(p.id));
    $$('.js-ms-complete', els.viewProject).forEach((b) => b.addEventListener('click', () => { repo.updateMilestone(p.id, b.dataset.msId, { status: 'Completed' }); refreshFromRepo(); }));
    $$('.js-ms-edit', els.viewProject).forEach((b) => b.addEventListener('click', () => {
      const m = p.milestones.find((x) => x.id === b.dataset.msId);
      if (m) openMilestoneModal(p.id, m);
    }));
    $$('.js-ms-del', els.viewProject).forEach((b) => b.addEventListener('click', () => {
      openConfirmModal('Delete milestone?', 'Remove this milestone from the project timeline?', () => { repo.deleteMilestone(p.id, b.dataset.msId); refreshFromRepo(); });
    }));
    $('#btn-add-member')?.addEventListener('click', () => {
      const val = $('#new-member-input')?.value.trim();
      if (!val || p.teamMembers.includes(val)) return;
      repo.updateProject(p.id, { teamMembers: [...p.teamMembers, val] });
      refreshFromRepo();
    });
    $$('.js-remove-member', els.viewProject).forEach((b) => b.addEventListener('click', () => {
      repo.updateProject(p.id, { teamMembers: p.teamMembers.filter((m) => m !== b.dataset.member) });
      refreshFromRepo();
    }));
    $('#btn-save-notes')?.addEventListener('click', () => {
      const notes = $('#detail-notes-input')?.value ?? '';
      repo.updateProject(p.id, { notes });
      refreshFromRepo();
    });
  }

  // ---------- Modals ----------
  let lastFocus = null;
  function openModal(title, html, onBind) {
    lastFocus = document.activeElement;
    els.modalTitle.textContent = title;
    els.modalBody.innerHTML = html;
    els.modalBackdrop.hidden = false;
    if (onBind) onBind(els.modalBody);
    const firstInput = els.modalBody.querySelector('input, select, textarea, button');
    (firstInput || els.modalClose).focus();
  }
  function closeModal() {
    els.modalBackdrop.hidden = true;
    els.modalBody.innerHTML = '';
    if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
  }

  function openConfirmModal(title, message, onConfirm) {
    openModal(title, `
      <p style="margin:0;color:var(--ink-2)">${escapeHTML(message)}</p>
      <div class="modal__foot">
        <button class="btn btn--ghost" type="button" id="m-cancel">Cancel</button>
        <button class="btn btn--danger" type="button" id="m-confirm">Confirm</button>
      </div>`, (body) => {
      $('#m-cancel', body).addEventListener('click', closeModal);
      $('#m-confirm', body).addEventListener('click', () => { closeModal(); onConfirm(); });
    });
  }

  function openHealthRulesModal() {
    openModal('Deterministic Health & Risk Rules', `
      <p style="margin:0;color:var(--ink-2)">Projects are never flagged arbitrarily. Health is computed from these explicit rules:</p>
      <ul class="rules-list">${HEALTH_RULES.map((r) => `<li><strong>${escapeHTML(r.title)} (${escapeHTML(r.severity)})</strong><small>${escapeHTML(r.description)}</small></li>`).join('')}</ul>
      <div class="modal__foot"><button class="btn btn--primary" type="button" id="m-ok">Got it</button></div>`, (b) => {
      $('#m-ok', b).addEventListener('click', closeModal);
    });
  }

  function openProjectModal(proj = null) {
    const isEdit = Boolean(proj);
    const p = proj || {
      name: '', description: '', owner: repo.githubUser, teamMembers: [repo.githubUser],
      startDate: todayStr(), deadline: '', priority: 'Medium', status: 'Planning',
      progress: 0, autoProgress: true, category: 'Software', tags: [], live: '', github: '', notes: '',
    };
    openModal(isEdit ? `Edit: ${p.name}` : 'Create New Project', `
      <form id="proj-form" class="form-grid">
        <div class="field field--full"><label for="pf-name">Project name *</label><input id="pf-name" required value="${escapeHTML(p.name)}" placeholder="e.g. Academic Thesis Portal" /></div>
        <div class="field field--full"><label for="pf-desc">Description</label><textarea id="pf-desc" placeholder="Project scope and goals…">${escapeHTML(p.description)}</textarea></div>
        <div class="field"><label for="pf-owner">Owner</label><input id="pf-owner" value="${escapeHTML(p.owner)}" /></div>
        <div class="field"><label for="pf-team">Team members (comma-separated)</label><input id="pf-team" value="${escapeHTML((p.teamMembers || []).join(', '))}" /></div>
        <div class="field"><label for="pf-start">Start date</label><input id="pf-start" type="date" value="${escapeHTML(p.startDate)}" /></div>
        <div class="field"><label for="pf-deadline">Deadline</label><input id="pf-deadline" type="date" value="${escapeHTML(p.deadline)}" /></div>
        <div class="field"><label for="pf-cat">Category</label><select id="pf-cat">${Schema.CATEGORIES.map((c) => `<option value="${escapeHTML(c)}"${p.category === c ? ' selected' : ''}>${escapeHTML(c)}</option>`).join('')}</select></div>
        <div class="field"><label for="pf-prio">Priority</label><select id="pf-prio">${Schema.PRIORITIES.map((x) => `<option value="${escapeHTML(x)}"${p.priority === x ? ' selected' : ''}>${escapeHTML(x)}</option>`).join('')}</select></div>
        <div class="field"><label for="pf-status">Status</label><select id="pf-status">${Schema.PROJECT_STATUSES.map((s) => `<option value="${escapeHTML(s)}"${p.status === s ? ' selected' : ''}>${escapeHTML(s)}</option>`).join('')}</select></div>
        <div class="field"><label for="pf-prog">Progress % (0–100)</label><input id="pf-prog" type="number" min="0" max="100" value="${Number(p.progress) || 0}" /></div>
        <div class="field field--full"><label for="pf-tags">Tags / Tech (comma-separated)</label><input id="pf-tags" value="${escapeHTML([...new Set([...(p.tech || []), ...(p.tags || [])])].join(', '))}" placeholder="React, Node.js, Academic" /></div>
        <div class="field"><label for="pf-gh">GitHub URL</label><input id="pf-gh" type="url" value="${escapeHTML(p.github)}" placeholder="https://github.com/..." /></div>
        <div class="field"><label for="pf-live">Live URL</label><input id="pf-live" type="url" value="${escapeHTML(p.live)}" placeholder="https://..." /></div>
        <div class="field field--full"><label for="pf-notes">Notes</label><textarea id="pf-notes">${escapeHTML(p.notes)}</textarea></div>
        <div class="modal__foot field--full">
          <button class="btn btn--ghost" type="button" id="pf-cancel">Cancel</button>
          <button class="btn btn--primary" type="submit">${isEdit ? 'Save changes' : 'Create project'}</button>
        </div>
      </form>`, (body) => {
      $('#pf-cancel', body).addEventListener('click', closeModal);
      $('#proj-form', body).addEventListener('submit', (e) => {
        e.preventDefault();
        const tags = $('#pf-tags', body).value.split(',').map((s) => s.trim()).filter(Boolean);
        const team = $('#pf-team', body).value.split(',').map((s) => s.trim()).filter(Boolean);
        const payload = {
          name: $('#pf-name', body).value.trim(),
          description: $('#pf-desc', body).value.trim(),
          owner: $('#pf-owner', body).value.trim() || repo.githubUser,
          teamMembers: team.length ? team : [repo.githubUser],
          startDate: $('#pf-start', body).value,
          deadline: $('#pf-deadline', body).value,
          category: $('#pf-cat', body).value,
          type: $('#pf-cat', body).value,
          priority: $('#pf-prio', body).value,
          status: $('#pf-status', body).value,
          progress: Math.max(0, Math.min(100, Number($('#pf-prog', body).value) || 0)),
          autoProgress: false,
          tags,
          tech: tags.slice(0, 8),
          github: safeUrl($('#pf-gh', body).value.trim()),
          live: safeUrl($('#pf-live', body).value.trim()),
          notes: $('#pf-notes', body).value,
        };
        if (isEdit) {
          repo.updateProject(p.id, payload);
          showToast(`Updated "${payload.name}"`);
        } else {
          const created = repo.createProject(payload);
          state.projectId = created.id;
          showToast(`Created project "${created.name}"`);
        }
        closeModal();
        refreshFromRepo();
      });
    });
  }

  function openTaskModal(defaultProjectId, task = null) {
    const isEdit = Boolean(task);
    const projects = repo.getProjects({ includeArchived: true });
    const projId = task?.projectId || defaultProjectId || projects[0]?.id;
    const currentProj = projects.find((x) => x.id === projId);
    const t = task || { title: '', description: '', assignee: repo.githubUser, priority: 'Medium', status: 'To Do', dueDate: '', tags: [], dependencies: [] };

    const depCandidates = (currentProj?.tasks || []).filter((x) => x.id !== t.id);
    openModal(isEdit ? `Edit Task: ${t.title}` : 'Add Task', `
      <form id="task-form" class="form-grid">
        <div class="field field--full"><label for="tf-title">Task title *</label><input id="tf-title" required value="${escapeHTML(t.title)}" /></div>
        <div class="field field--full"><label for="tf-desc">Description</label><textarea id="tf-desc">${escapeHTML(t.description)}</textarea></div>
        <div class="field"><label for="tf-proj">Project</label><select id="tf-proj">${projects.map((x) => `<option value="${escapeHTML(x.id)}"${x.id === projId ? ' selected' : ''}>${escapeHTML(x.name)}</option>`).join('')}</select></div>
        <div class="field"><label for="tf-assignee">Assigned person</label><input id="tf-assignee" value="${escapeHTML(t.assignee)}" /></div>
        <div class="field"><label for="tf-prio">Priority</label><select id="tf-prio">${Schema.PRIORITIES.map((x) => `<option value="${escapeHTML(x)}"${t.priority === x ? ' selected' : ''}>${escapeHTML(x)}</option>`).join('')}</select></div>
        <div class="field"><label for="tf-status">Status</label><select id="tf-status">${Schema.TASK_STATUSES.map((s) => `<option value="${escapeHTML(s)}"${t.status === s ? ' selected' : ''}>${escapeHTML(s)}</option>`).join('')}</select></div>
        <div class="field"><label for="tf-due">Due date</label><input id="tf-due" type="date" value="${escapeHTML(t.dueDate)}" /></div>
        <div class="field"><label for="tf-tags">Tags (comma-separated)</label><input id="tf-tags" value="${escapeHTML((t.tags || []).join(', '))}" /></div>
        ${depCandidates.length ? `<div class="field field--full"><label for="tf-deps">Dependencies (Ctrl/Cmd+Click)</label><select id="tf-deps" multiple size="3">${depCandidates.map((d) => `<option value="${escapeHTML(d.id)}"${(t.dependencies || []).includes(d.id) ? ' selected' : ''}>${escapeHTML(d.title)}</option>`).join('')}</select></div>` : ''}
        <div class="modal__foot field--full">
          <button class="btn btn--ghost" type="button" id="tf-cancel">Cancel</button>
          <button class="btn btn--primary" type="submit">${isEdit ? 'Save task' : 'Add task'}</button>
        </div>
      </form>`, (body) => {
      $('#tf-cancel', body).addEventListener('click', closeModal);
      $('#task-form', body).addEventListener('submit', (e) => {
        e.preventDefault();
        const selectedProjId = $('#tf-proj', body).value;
        const depsSel = $('#tf-deps', body);
        const deps = depsSel ? [...depsSel.selectedOptions].map((o) => o.value) : [];
        const payload = {
          projectId: selectedProjId,
          title: $('#tf-title', body).value.trim(),
          description: $('#tf-desc', body).value.trim(),
          assignee: $('#tf-assignee', body).value.trim() || 'Unassigned',
          priority: $('#tf-prio', body).value,
          status: $('#tf-status', body).value,
          dueDate: $('#tf-due', body).value,
          tags: $('#tf-tags', body).value.split(',').map((s) => s.trim()).filter(Boolean),
          dependencies: deps,
        };
        if (isEdit) { repo.updateTask(projId, t.id, payload); showToast(`Saved task "${payload.title}"`); }
        else { repo.addTask(selectedProjId, payload); showToast(`Added task "${payload.title}"`); }
        closeModal();
        refreshFromRepo();
      });
    });
  }

  function openMilestoneModal(projectId, ms = null) {
    const isEdit = Boolean(ms);
    const proj = repo.getProjectById(projectId);
    const m = ms || { title: '', description: '', targetDate: todayStr(), status: 'Pending', relatedTaskIds: [] };
    openModal(isEdit ? `Edit Milestone: ${m.title}` : 'Add Milestone', `
      <form id="ms-form" class="form-grid">
        <div class="field field--full"><label for="mf-title">Milestone title *</label><input id="mf-title" required value="${escapeHTML(m.title)}" /></div>
        <div class="field field--full"><label for="mf-desc">Description</label><textarea id="mf-desc">${escapeHTML(m.description)}</textarea></div>
        <div class="field"><label for="mf-date">Target date</label><input id="mf-date" type="date" value="${escapeHTML(m.targetDate)}" /></div>
        <div class="field"><label for="mf-status">Status</label><select id="mf-status">${Schema.MILESTONE_STATUSES.map((s) => `<option value="${escapeHTML(s)}"${m.status === s ? ' selected' : ''}>${escapeHTML(s)}</option>`).join('')}</select></div>
        ${proj?.tasks.length ? `<div class="field field--full"><label for="mf-tasks">Related tasks (Ctrl/Cmd+Click)</label><select id="mf-tasks" multiple size="4">${proj.tasks.map((t) => `<option value="${escapeHTML(t.id)}"${(m.relatedTaskIds || []).includes(t.id) ? ' selected' : ''}>${escapeHTML(t.title)}</option>`).join('')}</select></div>` : ''}
        <div class="modal__foot field--full">
          <button class="btn btn--ghost" type="button" id="mf-cancel">Cancel</button>
          <button class="btn btn--primary" type="submit">${isEdit ? 'Save milestone' : 'Add milestone'}</button>
        </div>
      </form>`, (body) => {
      $('#mf-cancel', body).addEventListener('click', closeModal);
      $('#ms-form', body).addEventListener('submit', (e) => {
        e.preventDefault();
        const tasksSel = $('#mf-tasks', body);
        const relatedTaskIds = tasksSel ? [...tasksSel.selectedOptions].map((o) => o.value) : [];
        const payload = {
          title: $('#mf-title', body).value.trim(),
          description: $('#mf-desc', body).value.trim(),
          targetDate: $('#mf-date', body).value,
          status: $('#mf-status', body).value,
          relatedTaskIds,
        };
        if (isEdit) repo.updateMilestone(projectId, m.id, payload);
        else repo.addMilestone(projectId, payload);
        closeModal();
        refreshFromRepo();
      });
    });
  }

  function openExportReportModal() {
    const snapshot = () => {
      const list = getScopedProjects().filter((p) => !p.archived);
      return {
        list,
        stats: computeOverviewStats(list),
        alerts: generateAlerts(list, repo.getAcknowledgedAlerts()),
      };
    };
    const activeCount = getScopedProjects().filter((p) => !p.archived).length;

    openModal('Export Monitoring Reports', `
      <p style="margin:0;color:var(--ink-2)">Generate an offline snapshot of your ${activeCount} active projects, health evaluations, tasks, and alerts. Everything is generated locally in this browser.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn btn--primary btn--sm export-btn" id="exp-md" type="button">Download Markdown Report (.md)</button>
        <button class="btn btn--glass btn--sm export-btn" id="exp-csv" type="button">Download Portfolio CSV (.csv)</button>
        <button class="btn btn--ghost btn--sm export-btn" id="exp-json" type="button">Download Full JSON Backup (.json)</button>
      </div>
      <p class="muted-note export-status" id="exp-status" role="status" aria-live="polite">Ready to export.</p>`, (body) => {
      const status = $('#exp-status', body);
      const buttons = $$('.export-btn', body);

      const runExport = async (btn, label, filename, mime, build, successMessage) => {
        if (btn.disabled) return;
        buttons.forEach((b) => { b.disabled = true; });
        setButtonLoading(btn, true, 'Preparing…');
        setExportStatus(status, label, true);
        try {
          // Let the loading state paint before the synchronous report generation starts.
          await settleFrame();
          await wait(350);
          const { list, stats, alerts } = snapshot();
          const content = build(list, stats, alerts);
          setExportStatus(status, 'Preparing download…', true);
          await settleFrame();
          downloadFile(filename, content, mime);
          showToast(`Exported ${successMessage}`);
          closeModal();
        } catch (err) {
          setButtonLoading(btn, false);
          buttons.forEach((b) => { b.disabled = false; });
          setExportStatus(status, `Export failed: ${err.message || err}`);
        }
      };

      $('#exp-md', body).addEventListener('click', (e) => {
        runExport(e.currentTarget, 'Collecting projects, tasks and alerts…', `rithhub-report-${todayStr()}.md`, 'text/markdown;charset=utf-8',
          (list, stats, alerts) => generateMarkdownReport(list, stats, alerts), 'Markdown status report');
      });
      $('#exp-csv', body).addEventListener('click', (e) => {
        runExport(e.currentTarget, 'Collecting project portfolio data…', `rithhub-projects-${todayStr()}.csv`, 'text/csv;charset=utf-8',
          (list) => generateProjectsCsv(list), 'Projects CSV');
      });
      $('#exp-json', body).addEventListener('click', (e) => {
        runExport(e.currentTarget, 'Collecting local projects, tasks and activity…', `rithhub-backup-${todayStr()}.json`, 'application/json',
          () => repo.exportState(), 'JSON backup');
      });
    });
  }

  function openShortcutsModal() {
    openModal('Keyboard Shortcuts', `
      <ul class="rules-list">
        <li><strong><kbd>/</kbd></strong><small>Focus the global search bar</small></li>
        <li><strong><kbd>Esc</kbd></strong><small>Close modal / popover / mobile drawer, or clear search</small></li>
        <li><strong><kbd>?</kbd></strong><small>Open this keyboard shortcuts guide</small></li>
      </ul>
      <div class="modal__foot"><button class="btn btn--primary" type="button" id="ks-ok">Close</button></div>`, (b) => {
      $('#ks-ok', b).addEventListener('click', closeModal);
    });
  }

  function openDataModal() {
    const info = repo.adapter.info();
    const hasDemo = repo.hasDemoData();
    openModal('Data Architecture, Storage & Backup', `
      <div class="rules-list">
        <li><strong>Static Hosting &amp; Storage Model</strong><small>RithHub is hosted statically on GitHub Pages. <code>projects.json</code> provides the read-only baseline; your edits, tasks, milestones, notes, and activity logs persist in <strong>${escapeHTML(info.kind)}</strong> (${(info.bytes / 1024).toFixed(1)} KB used). Changes are local to this browser and do not sync across devices without a backend API.</small></li>
        <li><strong>Modular Repository Layer</strong><small>Storage is isolated behind <code>RithHub.ProjectRepository</code> and <code>LocalStorageAdapter</code> in <code>assets/store.js</code> so a REST/database adapter can replace it later.</small></li>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn btn--primary btn--sm" id="dm-export" type="button">Export JSON backup</button>
        <label class="btn btn--glass btn--sm" style="cursor:pointer">Import JSON backup<input id="dm-import" type="file" accept="application/json" hidden /></label>
        ${hasDemo ? '<button class="btn btn--ghost btn--sm" id="dm-clear-demo" type="button">Clear demo data</button>' : '<button class="btn btn--ghost btn--sm" id="dm-restore-demo" type="button">Load sample demo data</button>'}
        <button class="btn btn--danger btn--sm" id="dm-reset" type="button">Reset all local edits</button>
      </div>
      <p class="muted-note" id="dm-msg" style="margin:0"></p>`, (body) => {
      const msg = $('#dm-msg', body);
      $('#dm-export', body).addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        setButtonLoading(btn, true, 'Preparing…');
        setExportStatus(msg, 'Collecting local projects, tasks and activity…', true);
        try {
          await settleFrame();
          await wait(250);
          downloadFile(`rithhub-backup-${todayStr()}.json`, repo.exportState(), 'application/json');
          showToast('Exported JSON backup');
          setExportStatus(msg, 'Backup downloaded to your Downloads folder.');
        } catch (err) {
          setExportStatus(msg, `Export failed: ${err.message || err}`);
        } finally {
          setButtonLoading(btn, false);
        }
      });
      $('#dm-import', body).addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          repo.importState(await file.text());
          closeModal();
          refreshFromRepo();
        } catch (err) {
          $('#dm-msg', body).textContent = `Import failed: ${err.message}`;
        }
      });
      $('#dm-clear-demo', body)?.addEventListener('click', () => { repo.clearDemoData(); closeModal(); refreshFromRepo(); });
      $('#dm-restore-demo', body)?.addEventListener('click', () => { repo.restoreDemoData(); closeModal(); refreshFromRepo(); });
      $('#dm-reset', body).addEventListener('click', () => {
        openConfirmModal('Reset all local edits?', 'This clears all custom projects, tasks, milestones, and notes saved in this browser.', () => {
          repo.resetAll();
          refreshFromRepo();
        });
      });
    });
  }

  // ---------- Render: Main Orchestrator ----------
  function render(animate = false) {
    allProjects = getScopedProjects();
    const scopedProjects = filterByArchive(allProjects);
    cachedAlerts = generateAlerts(allProjects.filter((p) => !p.archived), repo.getAcknowledgedAlerts());

    // Update global alert & task counters
    const unreadAlerts = cachedAlerts.filter((a) => !a.acknowledged).length;
    if (els.bellBadge) { els.bellBadge.hidden = unreadAlerts === 0; els.bellBadge.textContent = unreadAlerts > 99 ? '99+' : String(unreadAlerts); }
    if (els.navAlertsCount) { els.navAlertsCount.hidden = unreadAlerts === 0; els.navAlertsCount.textContent = unreadAlerts > 99 ? '99+' : String(unreadAlerts); }
    const totalTasksCount = scopedProjects.reduce((acc, p) => acc + p.tasks.length, 0);
    if (els.navTasksCount) els.navTasksCount.textContent = String(totalTasksCount);
    if (els.demoBanner) els.demoBanner.hidden = !repo.hasDemoData();
    if (els.storageBadge) {
      const customCount = allProjects.filter((p) => p.isCustom).length;
      els.storageBadge.textContent = customCount ? `local (${customCount} custom)` : 'projects.json + local';
    }

    const visibleForAnalytics = scopedProjects.filter((p) => matches(p, { ignore: 'status' }));
    const stats = computeOverviewStats(visibleForAnalytics);
    const dCounts = deployCounts(visibleForAnalytics);

    renderKpis(animate, stats, dCounts);
    renderAnalytics(animate, visibleForAnalytics, stats);
    renderTypeChips(scopedProjects);
    renderSubnav(scopedProjects);

    // Populate monitoring status filter options
    if (els.monitorStatusFilter) {
      els.monitorStatusFilter.innerHTML = `<option value="All">All statuses</option>${Schema.PROJECT_STATUSES.map((s) => `<option value="${escapeHTML(s)}"${state.monStatus === s ? ' selected' : ''}>${escapeHTML(s)}</option>`).join('')}`;
    }

    const list = sorted(scopedProjects.filter((p) => matches(p)));
    const totalPages = Math.max(1, Math.ceil(list.length / PER_PAGE));
    if (state.page > totalPages) state.page = totalPages;
    if (state.page < 1) state.page = 1;
    const start = (state.page - 1) * PER_PAGE;
    const pageItems = list.slice(start, start + PER_PAGE);

    $$('[data-proj-layout]').forEach((b) => {
      const active = b.dataset.projLayout === state.projLayout;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', String(active));
    });

    if (state.projLayout === 'table' && pageItems.length) {
      els.grid.className = 'table-wrap';
      const rows = pageItems.map((p) => {
        const h = p._health || evaluateProjectHealth(p);
        const doneT = p.tasks.filter((t) => t.status === 'Completed').length;
        return `<tr>
          <td><button class="link-btn js-open-project" type="button" data-project-id="${escapeHTML(p.id)}">${highlight(p.name, state.q)}</button></td>
          <td>${escapeHTML(p.category)}</td>
          <td><span class="prio-pill prio-pill--${escapeHTML(p.priority)}">${escapeHTML(p.priority)}</span></td>
          <td>${escapeHTML(p.status)}</td>
          <td><span class="health-pill health-pill--${h.cls}">${escapeHTML(h.health)}</span></td>
          <td>${p.progress}%</td>
          <td class="${h.isOverdue ? 'overdue-text' : ''}">${escapeHTML(p.deadline || '—')}</td>
          <td>${p.tasks.length ? `${doneT}/${p.tasks.length}` : '—'}</td>
        </tr>`;
      }).join('');
      els.grid.innerHTML = `<table class="data-table"><thead><tr><th>Project</th><th>Category</th><th>Priority</th><th>Status</th><th>Health</th><th>Progress</th><th>Deadline</th><th>Tasks</th></tr></thead><tbody>${rows}</tbody></table>`;
    } else {
      els.grid.className = 'grid';
      els.grid.replaceChildren(...pageItems.map(card));
    }
    if (!animate) pulseSwap(els.grid);
    els.empty.hidden = list.length > 0;
    renderPagination(list.length, totalPages);

    if (list.length === 0) {
      els.count.textContent = `Showing 0 of ${scopedProjects.length} projects`;
    } else if (totalPages > 1) {
      els.count.textContent = list.length === scopedProjects.length
        ? `Showing ${start + 1}–${start + pageItems.length} of ${list.length} projects`
        : `Showing ${start + 1}–${start + pageItems.length} of ${list.length} matching (${scopedProjects.length} total)`;
    } else {
      els.count.textContent = list.length === scopedProjects.length
        ? `Showing all ${list.length} projects`
        : `Showing ${list.length} of ${scopedProjects.length} projects`;
    }

    els.search.value = state.q;
    els.sort.value = state.sort;
    if (els.archiveFilter) els.archiveFilter.value = state.archive;
    if (els.healthFilter) els.healthFilter.value = state.health;

    // Render dedicated views when active
    if (state.view === 'tasks') renderTasksView(scopedProjects);
    if (state.view === 'timeline') renderTimelineView(list);
    if (state.view === 'alerts') renderAlertsView(cachedAlerts);
    if (state.view === 'project') renderProjectDetailView();

    // Hero summary
    const allStats = computeOverviewStats(allProjects.filter((p) => !p.archived));
    els.heroSub.textContent = `${allStats.totalProjects} projects · ${allStats.activeProjects} active · ${allStats.atRiskProjects} at risk · ${allStats.completedTasks}/${allStats.totalTasks} tasks done.`;

    syncURL(false);
  }

  function refreshFromRepo() {
    render(false);
  }

  // ---------- Sidebar / Mobile Drawer / Theme ----------
  function closeMobileNav() {
    document.body.classList.remove('mobile-nav-open');
    els.mobileMenuBtn?.setAttribute('aria-expanded', 'false');
  }
  function openMobileNav() {
    document.body.classList.add('mobile-nav-open');
    els.mobileMenuBtn?.setAttribute('aria-expanded', 'true');
    els.sidebarClose?.focus();
  }
  els.mobileMenuBtn?.addEventListener('click', () => {
    document.body.classList.contains('mobile-nav-open') ? closeMobileNav() : openMobileNav();
  });
  els.sidebarClose?.addEventListener('click', closeMobileNav);
  els.sidebarBackdrop?.addEventListener('click', closeMobileNav);

  function setCollapsed(collapsed, persist = true) {
    document.body.classList.toggle('sidebar-collapsed', collapsed);
    els.sidebarToggle.setAttribute('aria-expanded', String(!collapsed));
    els.sidebarToggle.setAttribute('aria-label', collapsed ? 'Expand sidebar' : 'Collapse sidebar');
    if (persist) { try { localStorage.setItem('rithhub-sidebar-collapsed', String(collapsed)); } catch { /* ignore */ } }
  }
  function toggleSubnav(open) {
    els.subnav.classList.toggle('is-open', open);
    $('.nav__item[data-view="projects"]', els.nav)?.setAttribute('aria-expanded', String(open));
  }

  const systemDark = () => matchMedia('(prefers-color-scheme: dark)').matches;
  const currentTheme = () => {
    const t = document.documentElement.dataset.theme;
    if (t === 'light' || t === 'navy') return t;
    if (t === 'dark') return 'navy';
    return systemDark() ? 'navy' : 'light';
  };
  function applyThemeIcon() {
    const navy = currentTheme() === 'navy';
    els.theme.setAttribute('aria-label', navy ? 'Switch to light mode' : 'Switch to navy mode');
    els.theme.title = navy ? 'Switch light / navy' : 'Switch navy / light';
  }
  els.theme.addEventListener('click', () => {
    const next = currentTheme() === 'navy' ? 'light' : 'navy';
    document.documentElement.dataset.theme = next;
    document.body.classList.add('theme-switching');
    setTimeout(() => document.body.classList.remove('theme-switching'), 420);
    try { localStorage.setItem('rithhub-theme', next); } catch { /* ignore */ }
    applyThemeIcon();
  });

  // ---------- Event Wiring ----------
  els.sidebarToggle.addEventListener('click', () => setCollapsed(!document.body.classList.contains('sidebar-collapsed')));
  els.nav.addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (!b) return;
    if (document.body.classList.contains('sidebar-collapsed')) setCollapsed(false);
    applyView(b.dataset.view, { push: true });
    toggleSubnav(b.dataset.view === 'projects' ? !els.subnav.classList.contains('is-open') : false);
    render();
  });
  els.subnav.addEventListener('click', (e) => {
    const b = e.target.closest('[data-type]');
    if (!b) return;
    state.type = b.dataset.type;
    state.page = 1;
    applyView('projects', { push: true });
    render();
  });

  function setStatus(value) {
    state.status = state.status === value ? 'All' : value;
    state.page = 1;
    if (state.view === 'analytics' || state.view === 'activity' || state.view === 'tasks' || state.view === 'alerts') applyView('projects');
    render();
  }

  els.kpis.addEventListener('click', (e) => {
    const b = e.target.closest('[data-kpi-action]');
    if (!b) return;
    const act = b.dataset.kpiAction;
    if (act === 'all') { Object.assign(state, { status: 'All', monStatus: 'All', health: 'All', page: 1 }); applyView('projects'); }
    else if (act === 'active') { Object.assign(state, { status: 'All', monStatus: 'All', health: 'All', archive: 'active', page: 1 }); applyView('projects'); }
    else if (act === 'completed_proj') { Object.assign(state, { monStatus: 'Completed', health: 'All', page: 1 }); applyView('projects'); }
    else if (act === 'on_hold') { Object.assign(state, { monStatus: 'On Hold', health: 'All', page: 1 }); applyView('projects'); }
    else if (act === 'at_risk') { Object.assign(state, { health: 'At Risk', monStatus: 'All', page: 1 }); applyView('projects'); }
    else if (act === 'overdue_proj') { Object.assign(state, { alertCat: 'Delayed Project' }); applyView('alerts'); }
    else if (act === 'tasks_all') { state.taskStatus = 'All'; applyView('tasks'); }
    else if (act === 'tasks_done') { state.taskStatus = 'Completed'; applyView('tasks'); }
    else if (act === 'tasks_pending') { state.taskStatus = 'To Do'; applyView('tasks'); }
    else if (act === 'completion_pct') { applyView('timeline'); }
    render();
  });

  els.quick.addEventListener('click', (e) => {
    const sb = e.target.closest('[data-status]');
    if (sb) { state.health = 'All'; setStatus(sb.dataset.status); return; }
    const hb = e.target.closest('[data-health]');
    if (hb) {
      state.health = state.health === hb.dataset.health ? 'All' : hb.dataset.health;
      state.page = 1;
      applyView('projects');
      render();
    }
  });

  els.flow.addEventListener('click', (e) => { const b = e.target.closest('[data-status]'); if (b) setStatus(b.dataset.status); });
  els.statusFilters?.addEventListener('click', (e) => { const b = e.target.closest('[data-status]'); if (b) setStatus(b.dataset.status); });
  els.refresh.addEventListener('click', () => { showSkeletons(); load(true, true); });

  let searchTimer;
  els.search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { state.q = els.search.value.trim(); state.page = 1; render(); }, 140);
  });
  els.sort.addEventListener('change', () => { state.sort = VALID_SORTS.includes(els.sort.value) ? els.sort.value : 'updated'; state.page = 1; render(); });
  els.archiveFilter?.addEventListener('change', () => { state.archive = els.archiveFilter.value; state.page = 1; render(); });
  els.healthFilter?.addEventListener('change', () => { state.health = els.healthFilter.value; state.page = 1; render(); });
  els.monitorStatusFilter?.addEventListener('change', () => { state.monStatus = els.monitorStatusFilter.value; state.page = 1; render(); });
  els.activityTypeFilter?.addEventListener('change', () => { state.activityType = els.activityTypeFilter.value; render(); });
  els.types.addEventListener('click', (e) => { const b = e.target.closest('[data-type]'); if (b) { state.type = b.dataset.type; state.page = 1; render(); } });

  function resetAllFilters() {
    clearTimeout(searchTimer);
    Object.assign(state, { q: '', type: 'All', status: 'All', monStatus: 'All', health: 'All', archive: 'active', page: 1 });
    render();
  }
  els.reset.addEventListener('click', resetAllFilters);
  $$('.js-reset-all').forEach((b) => b.addEventListener('click', resetAllFilters));

  els.pagination.addEventListener('click', (e) => {
    const b = e.target.closest('[data-page]');
    if (!b || b.disabled) return;
    const next = Number.parseInt(b.dataset.page, 10);
    if (!Number.isFinite(next) || next === state.page) return;
    state.page = next;
    render();
    if (els.projectsSection && els.projectsSection.getBoundingClientRect().top < 84) {
      els.projectsSection.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
    }
  });

  // Global delegated actions (project links, inline task status, edit/delete task, alert inspect/ack)
  document.addEventListener('click', (e) => {
    const openProj = e.target.closest('.js-open-project');
    if (openProj) { openProjectDetail(openProj.dataset.projectId); return; }

    const filterMon = e.target.closest('.js-filter-mon-status');
    if (filterMon) {
      state.monStatus = filterMon.dataset.monStatus;
      state.page = 1;
      applyView('projects');
      render();
      return;
    }

    const alertOpen = e.target.closest('.js-alert-open');
    if (alertOpen) {
      els.alertPopover.hidden = true;
      els.bellToggle.setAttribute('aria-expanded', 'false');
      openProjectDetail(alertOpen.dataset.projectId, alertOpen.dataset.tab || 'overview');
      return;
    }

    const alertAck = e.target.closest('.js-alert-ack');
    if (alertAck) { repo.acknowledgeAlert(alertAck.dataset.alertId); refreshFromRepo(); return; }

    const editTask = e.target.closest('.js-edit-task');
    if (editTask) {
      const p = repo.getProjectById(editTask.dataset.projectId);
      const t = p?.tasks.find((x) => x.id === editTask.dataset.taskId);
      if (t) openTaskModal(p.id, t);
      return;
    }

    const delTask = e.target.closest('.js-del-task');
    if (delTask) {
      openConfirmModal('Delete task?', 'Remove this task permanently from this project?', () => {
        repo.deleteTask(delTask.dataset.projectId, delTask.dataset.taskId);
        refreshFromRepo();
      });
      return;
    }

    // Close alert popover when clicking outside
    if (!els.alertPopover.hidden && !e.target.closest('.alert-pop-wrap')) {
      els.alertPopover.hidden = true;
      els.bellToggle.setAttribute('aria-expanded', 'false');
    }
  });

  document.addEventListener('change', (e) => {
    const taskSel = e.target.closest('.js-task-status');
    if (taskSel) {
      repo.updateTask(taskSel.dataset.projectId, taskSel.dataset.taskId, { status: taskSel.value });
      refreshFromRepo();
    }
  });

  // Bell popover toggle
  els.bellToggle?.addEventListener('click', () => {
    const nextOpen = els.alertPopover.hidden;
    if (nextOpen) {
      const top = cachedAlerts.filter((a) => !a.acknowledged).slice(0, 6);
      els.alertPopover.innerHTML = `
        <div class="alert-popover__head">
          <strong>Monitoring Alerts (${cachedAlerts.filter((a) => !a.acknowledged).length})</strong>
          <button class="link-btn" id="pop-view-all" type="button">View all →</button>
        </div>
        <div class="alert-popover__list">
          ${top.length ? top.map((a) => `
            <div class="alert-item alert-item--${a.severity}" style="padding:10px 12px">
              <div class="alert-item__copy">
                <strong style="font-size:12.5px">${escapeHTML(a.title)}</strong>
                <p style="font-size:11.5px">${escapeHTML(a.message)}</p>
              </div>
              <button class="btn btn--primary btn--sm js-alert-open" type="button" data-project-id="${escapeHTML(a.projectId)}" data-tab="${escapeHTML(a.targetTab || 'overview')}">Open</button>
            </div>`).join('') : '<p class="muted-note">No unread alerts.</p>'}
        </div>`;
      $('#pop-view-all', els.alertPopover)?.addEventListener('click', () => {
        els.alertPopover.hidden = true;
        els.bellToggle.setAttribute('aria-expanded', 'false');
        applyView('alerts');
        render();
      });
    }
    els.alertPopover.hidden = !nextOpen;
    els.bellToggle.setAttribute('aria-expanded', String(nextOpen));
  });

  els.btnNewProject?.addEventListener('click', () => openProjectModal());
  els.heroNewProject?.addEventListener('click', () => openProjectModal());
  els.heroExportReport?.addEventListener('click', openExportReportModal);
  $$('[data-proj-layout]').forEach((b) => b.addEventListener('click', () => { state.projLayout = b.dataset.projLayout; render(); }));
  els.openFullTimeline?.addEventListener('click', () => { applyView('timeline'); render(); });
  els.btnViewRules?.addEventListener('click', openHealthRulesModal);
  els.openDataModal?.addEventListener('click', openDataModal);
  els.bannerDataBtn?.addEventListener('click', openDataModal);
  els.bannerClearDemo?.addEventListener('click', () => { repo.clearDemoData(); showToast('Demo monitoring data cleared'); refreshFromRepo(); });
  els.modalClose?.addEventListener('click', closeModal);
  els.modalBackdrop?.addEventListener('click', (e) => { if (e.target === els.modalBackdrop) closeModal(); });

  document.addEventListener('keydown', (e) => {
    const active = document.activeElement;
    const inInput = /input|textarea|select/i.test(active?.tagName) || active?.isContentEditable;
    if (e.key === '?' && !e.ctrlKey && !e.metaKey && !inInput) {
      e.preventDefault();
      openShortcutsModal();
      return;
    }
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && active !== els.search && !inInput) {
      e.preventDefault();
      els.search.focus();
    }
    if (e.key === 'Escape') {
      if (!els.modalBackdrop.hidden) { closeModal(); return; }
      if (document.body.classList.contains('mobile-nav-open')) { closeMobileNav(); return; }
      if (!els.alertPopover.hidden) { els.alertPopover.hidden = true; els.bellToggle.setAttribute('aria-expanded', 'false'); return; }
      if (active === els.search) {
        clearTimeout(searchTimer);
        const hadQuery = Boolean(state.q || els.search.value);
        els.search.value = '';
        state.q = '';
        state.page = 1;
        if (hadQuery) render();
        els.search.blur();
      }
    }
  });

  window.addEventListener('popstate', () => {
    state = readStateFromURL();
    applyView(state.view, { push: false });
    render();
  });

  // ---------- Load & GitHub Enrichment ----------
  let savedCollapsed = false;
  try { savedCollapsed = localStorage.getItem('rithhub-sidebar-collapsed') === 'true'; } catch { /* ignore */ }
  setCollapsed(savedCollapsed, false);
  applyThemeIcon();
  applyView(state.view, { push: false });

  function showSkeletons(n = 6) {
    els.grid.innerHTML = '<div class="card card--skeleton"></div>'.repeat(n);
    els.empty.hidden = true;
    els.pagination.hidden = true;
    els.count.textContent = 'Refreshing…';
    document.body.classList.add('is-loading');
  }

  const repoSlug = (url) => {
    const m = String(url ?? '').match(/github\.com\/([^/]+\/[^/?#]+)/i);
    return m ? m[1].replace(/\.git$/i, '').toLowerCase() : '';
  };

  async function enrichFromGitHub(user, baseline) {
    if (!user) return { list: baseline, liveSynced: false, note: '' };
    try {
      const res = await fetch(`https://api.github.com/users/${encodeURIComponent(user)}/repos?per_page=100&type=owner&sort=pushed`, {
        headers: { Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) return { list: baseline, liveSynced: false, note: `GitHub API ${res.status}` };
      const repos = await res.json();
      if (!Array.isArray(repos)) return { list: baseline, liveSynced: false, note: '' };

      const bySlug = new Map();
      for (const r of repos) if (r && !r.fork && r.full_name) bySlug.set(r.full_name.toLowerCase(), r);

      const seenSlugs = new Set();
      const usedIds = new Set(baseline.map((p) => p.id));
      const merged = baseline.map((p) => {
        const key = repoSlug(p.github);
        if (key) seenSlugs.add(key);
        const r = key ? bySlug.get(key) : null;
        if (!r) return p;
        const pinned = new Set(p.pinned ?? []);
        const pTs = Schema.tsOf(p.updated);
        const rTs = Schema.tsOf(r.pushed_at);
        return {
          ...p,
          description: p.description || r.description || '',
          live: p.live || (!pinned.has('live') && r.homepage ? safeUrl(r.homepage) : ''),
          updated: rTs > pTs + 60000 ? r.pushed_at : p.updated,
        };
      });

      for (const [key, r] of bySlug) {
        if (seenSlugs.has(key)) continue;
        const baseId = r.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'repo';
        let id = baseId, n = 2;
        while (usedIds.has(id)) id = `${baseId}-${n++}`;
        usedIds.add(id);
        const owner = r.owner?.login ?? user;
        const pages = r.has_pages
          ? (r.name.toLowerCase() === `${owner.toLowerCase()}.github.io` ? `https://${r.name}/` : `https://${owner.toLowerCase()}.github.io/${r.name}/`)
          : '';
        const live = safeUrl(r.homepage) || pages;
        merged.push({
          id,
          name: r.name.replace(/[-_]+/g, ' '),
          description: r.description ?? '',
          type: r.language === 'Python' ? 'Python' : /bot|agent/i.test(r.name) ? 'Bot' : 'Static',
          tech: r.language ? [r.language] : [],
          github: r.html_url,
          live,
          status: live ? 'Live' : 'Completed',
          thumbnail: '',
          updated: r.pushed_at ?? null,
          private: false,
        });
      }
      return { list: merged, liveSynced: true, note: '' };
    } catch {
      return { list: baseline, liveSynced: false, note: 'offline fallback' };
    }
  }

  function load(animate, fetchRemote = false) {
    els.refresh.disabled = true;
    els.refresh.classList.add('is-busy');
    setButtonLoading(els.heroExportReport, true, 'Loading data…');
    const bust = els.refresh.dataset.used ? `?t=${Date.now()}` : '';
    els.refresh.dataset.used = '1';
    fetch(`projects.json${bust}`, { cache: 'no-cache' })
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then(async (data) => {
        if (!Array.isArray(data?.projects)) throw new Error('Invalid projects.json format');
        const { list, liveSynced, note } = fetchRemote
          ? await enrichFromGitHub(data.githubUser, data.projects)
          : { list: data.projects, liveSynced: false, note: '' };

        repo.init(list, data.githubUser ?? 'RITH-1437');
        const currentProjects = getScopedProjects();
        const cats = new Set(currentProjects.map((p) => p.category || p.type));
        if (state.type !== 'All' && !cats.has(state.type)) state.type = 'All';
        if (!VALID_DEPLOY_STATUSES.includes(state.status)) state.status = 'All';
        toggleSubnav(state.view === 'projects');

        if (data.githubUser) els.profile.href = `https://github.com/${encodeURIComponent(data.githubUser)}`;
        const genTs = liveSynced ? new Date() : (data.generated ? new Date(data.generated) : null);
        const dateLabel = genTs && !Number.isNaN(genTs.getTime())
          ? genTs.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
          : '';
        els.synced.textContent = liveSynced
          ? `Synced live ${dateLabel}`
          : (note ? `Synced (${note})` : `Synced ${dateLabel}`.trim());
        if (els.syncDot) {
          els.syncDot.className = `dot ${note ? 'dot--wip' : 'dot--live'}`;
        }
        render(animate);
      })
      .catch((err) => {
        applyView('overview', { push: false });
        els.synced.textContent = 'Sync failed';
        if (els.syncDot) els.syncDot.className = 'dot dot--critical';
        els.grid.innerHTML = `<div class="error"><strong>Couldn't load projects.json</strong> (${escapeHTML(err.message)}).<br>
          If you opened index.html straight from disk, run <code>npm run dev</code> and open <code>http://localhost:5173</code> instead.</div>`;
      })
      .finally(() => {
        els.refresh.disabled = false;
        els.refresh.classList.remove('is-busy');
        document.body.classList.remove('is-loading');
        setButtonLoading(els.heroExportReport, false);
      });
  }

  load(true);
})();
