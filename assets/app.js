/* RithHub dashboard: plain JS, no build step. Reads projects.json and renders cards. */
(() => {
  const $ = (s) => document.querySelector(s);
  const els = {
    grid: $('#grid'), stats: $('#stats'), types: $('#type-filters'), search: $('#search'),
    sort: $('#sort'), count: $('#result-count'), empty: $('#empty'), reset: $('#reset'),
    synced: $('#synced'), heroSub: $('#hero-sub'), tpl: $('#card-tpl'), theme: $('#theme-toggle'), profile: $('#profile-link'),
  };

  const STATUSES = [
    { key: 'Live', cls: 'live', label: 'Live' },
    { key: 'In progress', cls: 'wip', label: 'In progress' },
    { key: 'No deploy', cls: 'idle', label: 'No deploy' },
  ];
  const STATUS_RANK = { 'Live': 0, 'In progress': 1, 'No deploy': 2 };

  // State lives in the URL (?q=&type=&status=&sort=) so filtered views can be shared/bookmarked.
  const params = new URLSearchParams(location.search);
  const state = {
    q: params.get('q') ?? '',
    type: params.get('type') ?? 'All',
    status: params.get('status') ?? 'All',
    sort: params.get('sort') ?? 'updated',
  };
  let projects = [];

  // ---------- theme ----------
  const systemDark = () => matchMedia('(prefers-color-scheme: dark)').matches;
  const currentTheme = () => document.documentElement.dataset.theme || (systemDark() ? 'dark' : 'light');
  els.theme.addEventListener('click', () => {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('rithhub-theme', next); } catch { /* private mode */ }
  });

  // ---------- helpers ----------
  const norm = (s) => (s ?? '').toString().toLowerCase();
  const escapeHTML = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function highlight(text, q) {
    const safe = escapeHTML(text ?? '');
    if (!q) return safe;
    return safe.replace(new RegExp(`(${escapeRe(escapeHTML(q))})`, 'ig'), '<mark>$1</mark>');
  }
  function timeAgo(iso) {
    if (!iso) return "";
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    const units = [["y", 31536000], ["mo", 2592000], ["w", 604800], ["d", 86400], ["h", 3600], ["m", 60]];
    for (const [u, sec] of units) if (s >= sec) return `${Math.floor(s / sec)}${u} ago`;
    return "just now";
  }
  function hashHue(str) { let h = 0; for (const c of str) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 360; }
  function initials(name) {
    const words = name.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
    return (words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2)).toUpperCase();
  }
  function statusCls(status) { return STATUSES.find((s) => s.key === status)?.cls ?? 'idle'; }

  function matches(p, { ignore } = {}) {
    if (ignore !== 'type' && state.type !== 'All' && p.type !== state.type) return false;
    if (ignore !== 'status' && state.status !== 'All' && p.status !== state.status) return false;
    if (state.q) {
      const hay = norm([p.name, p.description, p.type, p.status, ...(p.tech ?? [])].join(' '));
      if (!norm(state.q).split(/\s+/).every((w) => hay.includes(w))) return false;
    }
    return true;
  }

  function sorted(list) {
    const by = {
      updated: (a, b) => (b.updated ?? '').localeCompare(a.updated ?? ''),
      name: (a, b) => a.name.localeCompare(b.name),
      status: (a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || (b.updated ?? '').localeCompare(a.updated ?? ''),
    }[state.sort] ?? (() => 0);
    return [...list].sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || by(a, b));
  }

  // ---------- render ----------
  function renderStats() {
    const visible = projects.filter((p) => matches(p, { ignore: 'status' }));
    const items = [{ key: 'All', label: 'All projects', cls: '' }, ...STATUSES];
    els.stats.innerHTML = items.map((s) => {
      const n = s.key === 'All' ? visible.length : visible.filter((p) => p.status === s.key).length;
      return `<button class="stat" type="button" data-status="${s.key}" aria-pressed="${state.status === s.key}">
        <span class="stat__num">${n}</span>
        <span class="stat__label">${s.cls ? `<span class="dot dot--${s.cls}"></span>` : ''}${s.label}</span>
      </button>`;
    }).join('');
  }

  function renderTypeChips() {
    const visible = projects.filter((p) => matches(p, { ignore: 'type' }));
    const counts = new Map();
    for (const p of visible) counts.set(p.type, (counts.get(p.type) ?? 0) + 1);
    const allTypes = [...new Set(projects.map((p) => p.type))].sort();
    const chips = [['All', visible.length], ...allTypes.map((t) => [t, counts.get(t) ?? 0])];
    els.types.innerHTML = chips.map(([t, n]) =>
      `<button class="chip" type="button" data-type="${escapeHTML(t)}" aria-pressed="${state.type === t}">${escapeHTML(t)} <span class="chip__n">${n}</span></button>`
    ).join('');
  }

  function card(p) {
    const node = els.tpl.content.firstElementChild.cloneNode(true);
    const hue = hashHue(p.name);
    node.style.setProperty('--art', `linear-gradient(135deg, hsl(${hue} 70% 55%), hsl(${(hue + 50) % 360} 70% 45%))`);
    node.querySelector('.card__art span').textContent = initials(p.name);

    const img = node.querySelector('img');
    if (p.thumbnail) {
      img.src = p.thumbnail;
      img.alt = `Screenshot of ${p.name}`;
      img.addEventListener('error', () => node.classList.add('card--noimg'), { once: true });
    } else node.classList.add('card--noimg');

    const status = node.querySelector('.status');
    status.textContent = p.status;
    status.classList.add(`status--${statusCls(p.status)}`);

    node.querySelector('.card__title').innerHTML = highlight(p.name, state.q);
    node.querySelector('.card__type').textContent = p.type;
    node.querySelector('.card__desc').innerHTML = highlight(p.description ?? '', state.q);

    const tech = p.tech ?? [];
    const max = 6;
    node.querySelector('.badges').innerHTML =
      tech.slice(0, max).map((t) => `<li class="badge">${highlight(t, state.q)}</li>`).join('') +
      (tech.length > max ? `<li class="badge badge--more" title="${escapeHTML(tech.slice(max).join(', '))}">+${tech.length - max}</li>` : '');

    const updated = node.querySelector('.card__updated');
    if (p.updated) { updated.innerHTML = `<span class="lbl">Updated </span>${timeAgo(p.updated)}`; updated.title = new Date(p.updated).toLocaleString(); }

    const gh = node.querySelector('.js-github');
    if (p.github) { gh.href = p.github; gh.setAttribute('aria-label', `${p.name} on GitHub`); }
    else { gh.removeAttribute('href'); gh.setAttribute('aria-disabled', 'true'); gh.querySelector('span').textContent = p.private ? 'Private' : 'No repo'; }

    const visit = node.querySelector('.js-visit');
    if (p.live) { visit.href = p.live; visit.setAttribute('aria-label', `Visit ${p.name}`); visit.title = p.live; }
    else { visit.removeAttribute('href'); visit.setAttribute('aria-disabled', 'true'); visit.querySelector('span').textContent = 'Not deployed'; visit.querySelector('svg').remove(); }
    return node;
  }

  function render() {
    renderStats();
    renderTypeChips();
    const list = sorted(projects.filter((p) => matches(p)));
    els.grid.replaceChildren(...list.map(card));
    els.empty.hidden = list.length > 0;
    els.count.textContent = list.length === projects.length ? `Showing all ${list.length} projects` : `Showing ${list.length} of ${projects.length} projects`;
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
    const qs = p.toString();
    history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
  }

  // ---------- events ----------
  let t;
  els.search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { state.q = els.search.value.trim(); render(); }, 120); });
  els.sort.addEventListener('change', () => { state.sort = els.sort.value; render(); });
  els.types.addEventListener('click', (e) => { const b = e.target.closest('[data-type]'); if (b) { state.type = b.dataset.type; render(); } });
  els.stats.addEventListener('click', (e) => { const b = e.target.closest('[data-status]'); if (b) { state.status = state.status === b.dataset.status ? 'All' : b.dataset.status; render(); } });
  els.reset.addEventListener('click', () => { Object.assign(state, { q: '', type: 'All', status: 'All' }); render(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement !== els.search && !/input|textarea|select/i.test(document.activeElement?.tagName)) { e.preventDefault(); els.search.focus(); }
    if (e.key === 'Escape' && document.activeElement === els.search) { els.search.value = ''; state.q = ''; render(); els.search.blur(); }
  });

  // ---------- load ----------
  fetch('projects.json', { cache: 'no-cache' })
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then((data) => {
      projects = (data.projects ?? []).filter((p) => !p.hidden);
      if (data.githubUser) els.profile.href = `https://github.com/${data.githubUser}`;
      const live = projects.filter((p) => p.status === 'Live').length;
      els.heroSub.textContent = `${projects.length} projects · ${live} live on the web · built by ${data.githubUser ?? 'me'}.`;
      if (data.generated) els.synced.textContent = `Last synced ${new Date(data.generated).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}`;
      render();
      els.types.querySelector("[aria-pressed=\"true\"]")?.scrollIntoView({ block: "nearest", inline: "center" });
    })
    .catch((err) => {
      els.grid.innerHTML = `<div class="error"><strong>Couldn't load projects.json</strong> (${escapeHTML(err.message)}).<br>
        If you opened index.html straight from disk, run <code>npm run dev</code> and open <code>http://localhost:5173</code> instead.</div>`;
    });
})();
