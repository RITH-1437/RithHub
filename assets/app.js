/* RithHub dashboard — source file (run `npm run build` to regenerate assets/app.min.js). Reads projects.json and drives the whole dashboard. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const els = {
    main: $('#main'), nav: $('#nav'), crumb: $('#crumb-current'), sidebar: $('#sidebar'), quick: $('#quick-filters'),
    sidebarToggle: $('#sidebar-toggle'), subnav: $('#subnav-projects'),
    kpis: $('#kpis'), donut: $('#donut'), donutTotal: $('#donut-total'),
    segs: $$('.donut__seg', $('#donut')),
    legend: $('#legend'), bars: $('#bars'), timeline: $('#timeline'),
    heroSub: $('#hero-sub'), synced: $('#synced'), profile: $('#profile-link'),
    search: $('#search'), sort: $('#sort'), statusFilters: $('#status-filters'), types: $('#type-filters'),
    count: $('#result-count'), grid: $('#grid'), empty: $('#empty'), reset: $('#reset'), pagination: $('#pagination'),
    projectsSection: $('#projects'),
    theme: $('#theme-toggle'), tpl: $('#card-tpl'), refresh: $('#refresh'), flow: $('#flow'),
  };

  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const STATUSES = [
    { key: 'Live', cls: 'live', label: 'Live' },
    { key: 'Completed', cls: 'idle', label: 'Completed' },
    { key: 'In progress', cls: 'wip', label: 'In progress' },
  ];
  const STATUS_RANK = { Live: 0, Completed: 1, 'In progress': 2 };
  const KPI_DEFS = [
    { key: 'All', cls: 'all', label: 'Total projects', tag: 'all time', icon: 'i-layer' },
    { key: 'Live', cls: 'live', label: 'Live projects', tag: 'deployed', icon: 'i-globe' },
    { key: 'Completed', cls: 'idle', label: 'Completed', tag: 'code ready', icon: 'i-box' },
    { key: 'In progress', cls: 'wip', label: 'In progress', tag: 'building', icon: 'i-code' },
  ];
  const VIEWS = { overview: 'Overview', projects: 'Projects', analytics: 'Analytics', activity: 'Activity' };
  const VALID_SORTS = ['updated', 'name', 'status'];
  const VALID_STATUSES = ['All', 'Live', 'Completed', 'In progress'];
  const PER_PAGE = 9;
  const normalizeStatus = (s) => {
    if (s === 'Live' || s === 'In progress' || s === 'Completed') return s;
    if (s === 'No deploy' || s === 'Done') return 'Completed';
    return 'Completed';
  };

  // State lives in the URL (?q=&type=&status=&sort=&view=&page=) so views can be shared/bookmarked.
  const params = new URLSearchParams(location.search);
  const sortParam = params.get('sort');
  const rawStatus = params.get('status');
  const statusParam = rawStatus === 'No deploy' || rawStatus === 'Done' ? 'Completed' : rawStatus;
  const pageParam = Number.parseInt(params.get('page'), 10);
  const state = {
    q: params.get('q') ?? '',
    type: params.get('type') ?? 'All',
    status: VALID_STATUSES.includes(statusParam) ? statusParam : 'All',
    sort: VALID_SORTS.includes(sortParam) ? sortParam : 'updated',
    view: VIEWS[params.get('view')] ? params.get('view') : 'overview',
    page: Number.isFinite(pageParam) && pageParam >= 1 ? pageParam : 1,
  };
  let projects = [], donutFrame = 0, kpiSettleTimer = 0;
  const countFrames = new Set();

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
    } catch {
      return '';
    }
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
    const ts = new Date(iso).getTime();
    if (Number.isNaN(ts)) return '';
    const s = (Date.now() - ts) / 1000;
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
  const statusCls = (status) => STATUSES.find((s) => s.key === normalizeStatus(status))?.cls ?? 'idle';

  function matches(p, { ignore } = {}) {
    const type = p.type ?? 'Other';
    const status = normalizeStatus(p.status);
    if (ignore !== 'type' && state.type !== 'All' && type !== state.type) return false;
    if (ignore !== 'status' && state.status !== 'All' && status !== state.status) return false;
    if (state.q) {
      const hay = norm([p.name ?? '', p.description, type, status, ...(p.tech ?? [])].join(' '));
      if (!norm(state.q).split(/\s+/).every((w) => hay.includes(w))) return false;
    }
    return true;
  }
  function sorted(list) {
    const by = {
      updated: (a, b) => (b.updated ?? '').localeCompare(a.updated ?? ''),
      name: (a, b) => (a.name ?? '').localeCompare(b.name ?? ''),
      status: (a, b) => (STATUS_RANK[normalizeStatus(a.status)] ?? 99) - (STATUS_RANK[normalizeStatus(b.status)] ?? 99) || (b.updated ?? '').localeCompare(a.updated ?? ''),
    }[state.sort] ?? (() => 0);
    return [...list].sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || by(a, b));
  }
  const statusCounts = (list) => ({
    All: list.length,
    Live: list.filter((p) => normalizeStatus(p.status) === 'Live').length,
    Completed: list.filter((p) => normalizeStatus(p.status) === 'Completed').length,
    'In progress': list.filter((p) => normalizeStatus(p.status) === 'In progress').length,
  });

  // ---------- Animation helpers ----------
  function animateCount(el, target, dur = 750) {
    if (REDUCED) { el.textContent = target; return; }
    const t0 = performance.now();
    let id = 0;
    const step = (now) => {
      countFrames.delete(id);
      const p = Math.min(1, (now - t0) / dur);
      el.textContent = Math.round(target * easeOut(p));
      if (p < 1) { id = requestAnimationFrame(step); countFrames.add(id); }
    };
    id = requestAnimationFrame(step);
    countFrames.add(id);
  }
  const CIRC = 2 * Math.PI * 38;
  function applyDonut(parts, progress = 1) {
    let offset = 0;
    [parts.live, parts.wip, parts.idle].forEach((f, i) => {
      const seg = els.segs[i];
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
      const p = Math.min(1, (now - t0) / 950);
      applyDonut(parts, easeOut(p));
      if (p < 1) donutFrame = requestAnimationFrame(step);
    };
    donutFrame = requestAnimationFrame(step);
  }

  // ---------- Render: KPI cards ----------
  function renderKpis(animate, counts) {
    for (const id of countFrames) cancelAnimationFrame(id);
    countFrames.clear();
    clearTimeout(kpiSettleTimer);
    const total = counts.All || 1;
    els.kpis.innerHTML = KPI_DEFS.map((k, i) => {
      const n = counts[k.key];
      const w = `${Math.round((n / total) * 100)}%`;
      return `<button class="kpi kpi--${k.cls}" type="button" style="--i:${i}" data-status="${k.key}" aria-pressed="${state.status === k.key}">
        <span class="kpi__top"><span class="kpi__icon"><svg aria-hidden="true"><use href="#${k.icon}" /></svg></span><span class="kpi__tag">${k.tag}</span></span>
        <strong class="kpi__value" data-count="${n}">${animate && !REDUCED ? 0 : n}</strong>
        <span class="kpi__label">${k.label}</span>
        <span class="kpi__track"><span class="kpi__fill" data-w="${w}" style="width:${animate && !REDUCED ? 0 : w}"></span></span>
      </button>`;
    }).join('');
    if (animate && !REDUCED) {
      els.kpis.classList.remove('is-settled');
      $$('.kpi__value', els.kpis).forEach((el, i) => animateCount(el, +el.dataset.count, 700 + i * 90));
      requestAnimationFrame(() => requestAnimationFrame(() => $$('.kpi__fill', els.kpis).forEach((f) => { f.style.width = f.dataset.w; })));
      kpiSettleTimer = setTimeout(() => els.kpis.classList.add('is-settled'), 950);
    } else {
      els.kpis.classList.add('is-settled');
    }
    $$('[data-count]', els.quick).forEach((el) => { el.textContent = counts[el.dataset.count]; });
    $$('[data-count]', els.flow).forEach((el) => { el.textContent = counts[el.dataset.count]; });
    $$('.quick__item', els.quick).forEach((b) => b.setAttribute('aria-pressed', String(state.status === b.dataset.status)));
    $$('.flow-node', els.flow).forEach((b) => b.setAttribute('aria-pressed', String(state.status === b.dataset.status)));
    if (els.statusFilters) {
      $$('[data-count]', els.statusFilters).forEach((el) => { el.textContent = counts[el.dataset.count]; });
      $$('.chip', els.statusFilters).forEach((b) => b.setAttribute('aria-pressed', String(state.status === b.dataset.status)));
    }
  }

  // ---------- Render: analytics ----------
  function renderAnalytics(animate, visible) {
    const counts = statusCounts(visible);
    const total = counts.All || 1;
    els.donutTotal.textContent = counts.All;
    els.donut.dataset.empty = counts.All === 0 ? 'true' : 'false';
    els.legend.innerHTML = STATUSES.map((s) =>
      `<li><span class="dot dot--${s.cls}"></span>${s.label}<b>${counts[s.key]}</b></li>`).join('');

    const parts = { live: counts.Live / total, wip: counts['In progress'] / total, idle: counts.Completed / total };
    animate && !REDUCED ? animateDonut(parts) : applyDonut(parts, 1);

    const tech = new Map();
    for (const p of visible) for (const t of p.tech ?? []) tech.set(t, (tech.get(t) ?? 0) + 1);
    const top = [...tech].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 7);
    const max = top[0]?.[1] || 1;
    els.bars.innerHTML = top.map(([name, n]) =>
      `<li><div class="bar__top"><span class="bar__name">${escapeHTML(name)}</span><span class="bar__n">${n}</span></div>
       <div class="bar__track"><span class="bar__fill" data-w="${Math.round((n / max) * 100)}%" style="width:${animate && !REDUCED ? 0 : Math.round((n / max) * 100) + '%'}"></span></div></li>`).join('');
    if (animate && !REDUCED) {
      requestAnimationFrame(() => requestAnimationFrame(() => $$('.bar__fill', els.bars).forEach((f) => { f.style.width = f.dataset.w; })));
    }

    const recent = [...visible].sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? '')).slice(0, 6);
    els.timeline.innerHTML = recent.map((p) => {
      const url = safeUrl(p.live) || safeUrl(p.github) || '';
      const name = escapeHTML(p.name ?? '');
      return `<li>${url ? `<a href="${escapeHTML(url)}" target="_blank" rel="noopener">${name}</a>` : `<span>${name}</span>`}
        <small>${timeAgo(p.updated) || 'no date'} · ${escapeHTML(normalizeStatus(p.status))}</small></li>`;
    }).join('');
  }

  // ---------- Render: filters ----------
  function renderTypeChips() {
    const visible = projects.filter((p) => matches(p, { ignore: 'type' }));
    const counts = new Map();
    for (const p of visible) { const t = p.type ?? 'Other'; counts.set(t, (counts.get(t) ?? 0) + 1); }
    const allTypes = [...new Set(projects.map((p) => p.type ?? 'Other'))].sort();
    const chips = [['All', visible.length], ...allTypes.map((t) => [t, counts.get(t) ?? 0])];
    els.types.innerHTML = chips.map(([t, n]) =>
      `<button class="chip" type="button" data-type="${escapeHTML(t)}" aria-pressed="${state.type === t}">${escapeHTML(t)} <span class="chip__n">${n}</span></button>`).join('');
  }

  // ---------- Render: project card ----------
  function card(p, i) {
    const node = els.tpl.content.firstElementChild.cloneNode(true);
    const name = p.name ?? '';
    const statusText = normalizeStatus(p.status);
    const typeText = p.type ?? 'Other';
    node.style.setProperty('--i', i);
    node.querySelector('.card__art span').textContent = initials(name);

    const img = node.querySelector('img');
    const thumb = safeThumb(p.thumbnail);
    if (thumb) {
      const webp = thumb.replace(/\.png(?=$|\?)/i, '.webp');
      img.addEventListener('error', () => {
        if (img.dataset.fallback !== 'png' && webp !== thumb) { img.dataset.fallback = 'png'; img.src = thumb; }
        else node.classList.add('card--noimg');
      });
      img.src = webp;
      img.alt = `Screenshot of ${name}`;
    } else node.classList.add('card--noimg');

    const status = node.querySelector('.status');
    status.textContent = statusText;
    status.classList.add(`status--${statusCls(statusText)}`);
    node.querySelector('.card__title').innerHTML = highlight(name, state.q);
    node.querySelector('.card__type').textContent = typeText;
    node.querySelector('.card__desc').innerHTML = highlight(p.description ?? '', state.q);

    const tech = p.tech ?? [], max = 6;
    node.querySelector('.badges').innerHTML =
      tech.slice(0, max).map((t) => `<li class="badge">${highlight(t, state.q)}</li>`).join('') +
      (tech.length > max ? `<li class="badge badge--more" title="${escapeHTML(tech.slice(max).join(', '))}">+${tech.length - max}</li>` : '');

    const updated = node.querySelector('.card__updated');
    const ago = timeAgo(p.updated);
    if (ago) {
      updated.innerHTML = `<span class="lbl">Updated </span>${ago}`;
      updated.title = new Date(p.updated).toLocaleString();
    }
    const ghUrl = safeUrl(p.github);
    const gh = node.querySelector('.js-github');
    if (ghUrl) { gh.href = ghUrl; gh.setAttribute('aria-label', `${name} on GitHub`); }
    else { gh.removeAttribute('href'); gh.setAttribute('aria-disabled', 'true'); gh.querySelector('span').textContent = p.private ? 'Private' : 'No repo'; }
    const liveUrl = safeUrl(p.live);
    const visit = node.querySelector('.js-visit');
    if (liveUrl) { visit.href = liveUrl; visit.setAttribute('aria-label', `Visit ${name}`); visit.title = liveUrl; }
    else { visit.removeAttribute('href'); visit.setAttribute('aria-disabled', 'true'); visit.querySelector('span').textContent = 'Not deployed'; visit.querySelector('svg').remove(); }
    return node;
  }

  // ---------- Render: pagination ----------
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

  // ---------- Render: everything ----------
  function render(animate = false) {
    const visible = projects.filter((p) => matches(p, { ignore: 'status' }));
    const counts = statusCounts(visible);
    renderKpis(animate, counts);
    renderAnalytics(animate, visible);
    renderTypeChips();
    updateSubnavActive();
    const list = sorted(projects.filter((p) => matches(p)));
    const totalPages = Math.max(1, Math.ceil(list.length / PER_PAGE));
    if (state.page > totalPages) state.page = totalPages;
    if (state.page < 1) state.page = 1;
    const start = (state.page - 1) * PER_PAGE;
    const pageItems = list.slice(start, start + PER_PAGE);
    els.grid.replaceChildren(...pageItems.map(card));
    els.empty.hidden = list.length > 0;
    renderPagination(list.length, totalPages);
    if (list.length === 0) {
      els.count.textContent = `Showing 0 of ${projects.length} projects`;
    } else if (totalPages > 1) {
      els.count.textContent = `Showing ${start + 1}–${start + pageItems.length} of ${list.length} projects`;
    } else {
      els.count.textContent = list.length === projects.length
        ? `Showing all ${list.length} projects` : `Showing ${list.length} of ${projects.length} projects`;
    }
    els.search.value = state.q;
    els.sort.value = state.sort;
    syncURL();
  }

  function syncURL() {
    const p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.type !== 'All') p.set('type', state.type);
    if (state.status !== 'All') p.set('status', state.status);
    if (state.sort !== 'updated') p.set('sort', state.sort);
    if (state.view !== 'overview') p.set('view', state.view);
    if (state.page > 1) p.set('page', String(state.page));
    const qs = p.toString();
    history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
  }

  // ---------- Views / theme / sidebar ----------
  function applyView(view) {
    if (!VIEWS[view]) return;
    state.view = view;
    els.main.dataset.view = view;
    els.crumb.textContent = VIEWS[view];
    $$('.nav__item', els.nav).forEach((b) => {
      const active = b.dataset.view === view;
      b.classList.toggle('is-active', active);
      active ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
    });
    if (matchMedia('(max-width: 980px)').matches) {
      els.nav.querySelector('.nav__item.is-active')?.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'nearest', inline: 'center' });
    }
    syncURL();
  }

  function updateSidebarTitles() {
    const collapsed = document.body.classList.contains('sidebar-collapsed');
    $$('.nav__item', els.nav).forEach((b) => {
      const label = $('.nav__label', b)?.textContent?.trim() ?? '';
      if (collapsed) b.title = label; else b.removeAttribute('title');
    });
    $$('.quick__item', els.quick).forEach((b) => {
      const label = $('.quick__label', b)?.textContent?.trim() ?? '';
      if (collapsed) b.title = label; else b.removeAttribute('title');
    });
  }
  function setCollapsed(collapsed, persist = true) {
    document.body.classList.toggle('sidebar-collapsed', collapsed);
    els.sidebarToggle.setAttribute('aria-expanded', String(!collapsed));
    els.sidebarToggle.setAttribute('aria-label', collapsed ? 'Expand sidebar' : 'Collapse sidebar');
    updateSidebarTitles();
    if (persist) { try { localStorage.setItem('rithhub-sidebar-collapsed', String(collapsed)); } catch { /* private mode */ } }
  }
  function toggleSubnav(open) {
    els.subnav.classList.toggle('is-open', open);
    $('.nav__item[data-view="projects"]', els.nav)?.setAttribute('aria-expanded', String(open));
  }
  function updateSubnavActive() {
    $$('.subnav__item', els.subnav).forEach((b) => b.classList.toggle('is-active', b.dataset.type === state.type));
  }
  function renderSubnav() {
    const types = [...new Set(projects.map((p) => p.type))].sort();
    els.subnav.innerHTML = [['All', 'All types'], ...types.map((t) => [t, t])]
      .map(([value, label]) => `<li><button class="subnav__item" type="button" data-type="${escapeHTML(value)}">${escapeHTML(label)}</button></li>`).join('');
    updateSubnavActive();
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
    try { localStorage.setItem('rithhub-theme', next); } catch { /* private mode */ }
    applyThemeIcon();
  });
  els.sidebarToggle.addEventListener('click', () => setCollapsed(!document.body.classList.contains('sidebar-collapsed')));
  els.nav.addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (!b) return;
    // A click on a collapsed rail expands it first, then switches the view.
    if (document.body.classList.contains('sidebar-collapsed')) setCollapsed(false);
    applyView(b.dataset.view);
    toggleSubnav(b.dataset.view === 'projects' ? !els.subnav.classList.contains('is-open') : false);
  });
  els.subnav.addEventListener('click', (e) => {
    const b = e.target.closest('[data-type]');
    if (!b) return;
    state.type = b.dataset.type;
    state.page = 1;
    applyView('projects');
    render();
  });

  // ---------- Filter events ----------
  function setStatus(value) {
    state.status = state.status === value ? 'All' : value;
    state.page = 1;
    if (state.view === 'analytics' || state.view === 'activity') applyView('projects');
    render();
  }
  els.kpis.addEventListener('click', (e) => { const b = e.target.closest('[data-status]'); if (b) setStatus(b.dataset.status); });
  els.quick.addEventListener('click', (e) => { const b = e.target.closest('[data-status]'); if (b) setStatus(b.dataset.status); });
  els.flow.addEventListener('click', (e) => { const b = e.target.closest('[data-status]'); if (b) setStatus(b.dataset.status); });
  if (els.statusFilters) els.statusFilters.addEventListener('click', (e) => { const b = e.target.closest('[data-status]'); if (b) setStatus(b.dataset.status); });
  els.refresh.addEventListener('click', () => { showSkeletons(); load(true); });
  let t;
  els.search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { state.q = els.search.value.trim(); state.page = 1; render(); }, 140); });
  els.sort.addEventListener('change', () => { state.sort = VALID_SORTS.includes(els.sort.value) ? els.sort.value : 'updated'; state.page = 1; render(); });
  els.types.addEventListener('click', (e) => { const b = e.target.closest('[data-type]'); if (b) { state.type = b.dataset.type; state.page = 1; render(); } });
  els.reset.addEventListener('click', () => { clearTimeout(t); Object.assign(state, { q: '', type: 'All', status: 'All', page: 1 }); render(); });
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
  document.addEventListener('keydown', (e) => {
    const active = document.activeElement;
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && active !== els.search && !/input|textarea|select/i.test(active?.tagName) && !active?.isContentEditable) {
      e.preventDefault();
      els.search.focus();
    }
    if (e.key === 'Escape') {
      if (active === els.search) {
        clearTimeout(t);
        const hadQuery = Boolean(state.q || els.search.value);
        els.search.value = '';
        state.q = '';
        state.page = 1;
        if (hadQuery) render();
        els.search.blur();
      }
    }
  });

  // ---------- Load ----------
  let savedCollapsed = false;
  try { savedCollapsed = localStorage.getItem('rithhub-sidebar-collapsed') === 'true'; } catch { /* private mode */ }
  setCollapsed(savedCollapsed, false);
  applyThemeIcon();
  applyView(state.view);
  function showSkeletons(n = 6) {
    els.grid.innerHTML = '<div class="card card--skeleton"></div>'.repeat(n);
    els.empty.hidden = true;
    els.pagination.hidden = true;
    els.count.textContent = 'Refreshing…';
    document.body.classList.add('is-loading');
  }
  function load(animate) {
    els.refresh.disabled = true;
    els.refresh.classList.add('is-busy');
    const bust = els.refresh.dataset.used ? `?t=${Date.now()}` : '';
    els.refresh.dataset.used = '1';
    fetch(`projects.json${bust}`, { cache: 'no-cache' })
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((data) => {
        if (!Array.isArray(data?.projects)) throw new Error('Invalid projects.json format');
        projects = data.projects
          .filter((p) => !p.hidden)
          .map((p) => ({ ...p, name: p.name ?? '', status: normalizeStatus(p.status), type: p.type ?? 'Other' }));
        const types = new Set(projects.map((p) => p.type));
        if (state.type !== 'All' && !types.has(state.type)) state.type = 'All';
        if (!VALID_STATUSES.includes(state.status)) state.status = 'All';
        renderSubnav();
        toggleSubnav(state.view === 'projects');
        const live = projects.filter((p) => p.status === 'Live').length;
        const completed = projects.filter((p) => p.status === 'Completed').length;
        els.heroSub.textContent = `${projects.length} projects · ${live} live · ${completed} completed · built by ${data.githubUser ?? 'me'}.`;
        if (data.githubUser) els.profile.href = `https://github.com/${encodeURIComponent(data.githubUser)}`;
        const genTs = data.generated ? new Date(data.generated) : null;
        els.synced.textContent = genTs && !Number.isNaN(genTs.getTime())
          ? `Synced ${genTs.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}`
          : 'Synced';
        render(animate);
      })
      .catch((err) => {
        applyView('overview');
        els.synced.textContent = 'Sync failed';
        els.grid.innerHTML = `<div class="error"><strong>Couldn't load projects.json</strong> (${escapeHTML(err.message)}).<br>
          If you opened index.html straight from disk, run <code>npm run dev</code> and open <code>http://localhost:5173</code> instead.</div>`;
      })
      .finally(() => {
        els.refresh.disabled = false;
        els.refresh.classList.remove('is-busy');
        document.body.classList.remove('is-loading');
      });
  }
  load(true);
})();
