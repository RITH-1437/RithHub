/* RithHub · Visual Charts & Gantt / Milestone Timeline Renderers */
(() => {
  const RithHub = (window.RithHub = window.RithHub || {});

  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const HEALTH_SERIES = [
    { key: 'Healthy', cls: 'healthy', label: 'Healthy' },
    { key: 'At Risk', cls: 'risk', label: 'At Risk' },
    { key: 'Critical', cls: 'critical', label: 'Critical' },
    { key: 'Completed', cls: 'done', label: 'Completed' },
    { key: 'Paused', cls: 'paused', label: 'On Hold / Cancelled' },
  ];

  const TASK_SERIES = [
    { key: 'Completed', cls: 'done', label: 'Completed' },
    { key: 'In Progress', cls: 'wip', label: 'In Progress' },
    { key: 'Review', cls: 'review', label: 'Review' },
    { key: 'To Do', cls: 'todo', label: 'To Do' },
    { key: 'Blocked', cls: 'critical', label: 'Blocked' },
  ];

  function renderHealthChart(el, healthMap, total) {
    if (!el) return;
    const denom = total || 1;
    const segs = HEALTH_SERIES.map((s) => {
      const n = healthMap[s.key] ?? 0;
      const pct = ((n / denom) * 100).toFixed(2);
      return `<span class="segbar__seg segbar__seg--${s.cls}" style="width:${pct}%" title="${s.label}: ${n}"></span>`;
    }).join('');
    const list = HEALTH_SERIES.map((s) => {
      const n = healthMap[s.key] ?? 0;
      const pct = total ? Math.round((n / total) * 100) : 0;
      return `<li><span class="dot dot--${s.cls}"></span><span>${s.label}</span><b>${n} <small>(${pct}%)</small></b></li>`;
    }).join('');
    el.innerHTML = `
      <div class="segbar" role="img" aria-label="Project health breakdown">${segs}</div>
      <ul class="legend legend--compact">${list}</ul>`;
  }

  function renderTaskCompletionChart(el, stats) {
    if (!el) return;
    const total = stats.totalTasks || 0;
    const denom = total || 1;
    if (total === 0) {
      el.innerHTML = `<p class="muted-note">No tasks tracked yet. Add tasks inside a project or Tasks view.</p>`;
      return;
    }
    const segs = TASK_SERIES.map((s) => {
      const n = stats.taskStatusMap[s.key] ?? 0;
      const pct = ((n / denom) * 100).toFixed(2);
      return `<span class="segbar__seg segbar__seg--${s.cls}" style="width:${pct}%" title="${s.label}: ${n}"></span>`;
    }).join('');
    const list = TASK_SERIES.map((s) => {
      const n = stats.taskStatusMap[s.key] ?? 0;
      return `<li><span class="dot dot--${s.cls}"></span><span>${s.label}</span><b>${n}</b></li>`;
    }).join('');
    el.innerHTML = `
      <div class="task-chart-head">
        <strong>${stats.overallCompletion}%</strong>
        <span>${stats.completedTasks} of ${total} tasks completed</span>
      </div>
      <div class="segbar" role="img" aria-label="Task completion breakdown">${segs}</div>
      <ul class="legend legend--compact">${list}</ul>`;
  }

  function renderProjectProgressList(el, projects) {
    if (!el) return;
    const list = [...projects]
      .filter((p) => p.status !== 'Cancelled')
      .sort((a, b) => {
        const aScore = (a.tasks?.length ? 1 : 0) + (a.deadline ? 1 : 0);
        const bScore = (b.tasks?.length ? 1 : 0) + (b.deadline ? 1 : 0);
        return bScore - aScore || Date.parse(b.updated || 0) - Date.parse(a.updated || 0);
      })
      .slice(0, 7);

    if (!list.length) {
      el.innerHTML = `<p class="muted-note">No matching projects to display.</p>`;
      return;
    }

    el.innerHTML = list
      .map((p) => {
        const pct = Math.max(0, Math.min(100, Number(p.progress) || 0));
        const h = p._health || { health: 'Healthy', cls: 'healthy' };
        return `<li>
          <div class="bar__top">
            <button class="bar__link js-open-project" type="button" data-project-id="${esc(p.id)}">${esc(p.name)}</button>
            <span class="bar__meta"><span class="health-pill health-pill--${h.cls}">${esc(h.health)}</span><b>${pct}%</b></span>
          </div>
          <div class="bar__track"><span class="bar__fill bar__fill--${h.cls}" style="width:${pct}%"></span></div>
        </li>`;
      })
      .join('');
  }

  function renderGanttTimeline(el, projects, { compact = false, rangeDays = 0, singleProject = false } = {}) {
    if (!el) return;
    const today = RithHub.Monitoring.todayStr();
    const todayMs = Date.parse(`${today}T00:00:00Z`);

    // Filter projects with schedule data (startDate, deadline, or milestones)
    const scheduled = projects
      .map((p) => {
        const dates = [];
        if (p.startDate) dates.push(p.startDate);
        if (p.deadline) dates.push(p.deadline);
        for (const m of p.milestones || []) if (m.targetDate) dates.push(m.targetDate);
        if (singleProject) {
          for (const t of p.tasks || []) if (t.dueDate) dates.push(t.dueDate);
        }
        const valid = dates.filter((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`))).sort();
        if (!valid.length) return null;
        const start = p.startDate && !Number.isNaN(Date.parse(`${p.startDate}T00:00:00Z`)) ? p.startDate : valid[0];
        const end = p.deadline && !Number.isNaN(Date.parse(`${p.deadline}T00:00:00Z`)) ? p.deadline : valid[valid.length - 1];
        const sMs = Date.parse(`${start}T00:00:00Z`);
        const eMs = Math.max(sMs + 86400000, Date.parse(`${end}T00:00:00Z`));
        return { project: p, start, end, sMs, eMs };
      })
      .filter(Boolean)
      .sort((a, b) => a.sMs - b.sMs || a.eMs - b.eMs);

    const items = compact ? scheduled.slice(0, 6) : scheduled;
    if (!items.length) {
      el.innerHTML = `<div class="empty-inline">No projects have start/deadline dates or milestones yet. Edit a project to set a schedule.</div>`;
      return;
    }

    let minMs, maxMs;
    if (rangeDays > 0) {
      minMs = todayMs - Math.floor(rangeDays * 0.45) * 86400000;
      maxMs = todayMs + Math.ceil(rangeDays * 0.55) * 86400000;
    } else {
      minMs = Math.min(todayMs - 7 * 86400000, ...items.map((x) => x.sMs));
      maxMs = Math.max(todayMs + 14 * 86400000, ...items.map((x) => x.eMs));
      // Include overdue today extension
      for (const x of items) {
        if (x.project._health?.isOverdue) maxMs = Math.max(maxMs, todayMs + 3 * 86400000);
      }
    }
    const spanMs = Math.max(86400000 * 7, maxMs - minMs);
    const pctAt = (ms) => Math.max(0, Math.min(100, ((ms - minMs) / spanMs) * 100));
    const fmtShort = (ms) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const todayPct = pctAt(todayMs);

    // Axis ticks (5 ticks)
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => {
      const ms = minMs + spanMs * f;
      return `<span style="left:${(f * 100).toFixed(1)}%">${esc(fmtShort(ms))}</span>`;
    }).join('');

    const rowsHtml = items.map(({ project: p, start, end, sMs, eMs }) => {
      const left = pctAt(sMs);
      const right = pctAt(eMs);
      const width = Math.max(2, right - left);
      const h = p._health || { health: 'Healthy', cls: 'healthy', isOverdue: false };
      const prog = Math.max(0, Math.min(100, Number(p.progress) || 0));

      // Overdue extension bar from deadline to today
      let delayHtml = '';
      if (h.isOverdue && todayMs > eMs) {
        const dLeft = pctAt(eMs);
        const dWidth = Math.max(1, pctAt(todayMs) - dLeft);
        delayHtml = `<span class="gantt__delay" style="left:${dLeft.toFixed(2)}%;width:${dWidth.toFixed(2)}%" title="Overdue beyond ${esc(end)}"></span>`;
      }

      // Milestone markers
      const msHtml = (p.milestones || []).map((m) => {
        if (!m.targetDate) return '';
        const mMs = Date.parse(`${m.targetDate}T00:00:00Z`);
        if (Number.isNaN(mMs)) return '';
        const mPos = pctAt(mMs);
        const mCls = m.status === 'Completed' ? 'done' : (m.targetDate < today ? 'overdue' : 'pending');
        return `<span class="gantt__ms gantt__ms--${mCls}" style="left:${mPos.toFixed(2)}%" title="Milestone: ${esc(m.title)} (${esc(m.targetDate)} · ${esc(m.status)})"></span>`;
      }).join('');

      return `<div class="gantt__row">
        <div class="gantt__label">
          <button class="gantt__name js-open-project" type="button" data-project-id="${esc(p.id)}" title="${esc(p.name)}">${esc(p.name)}</button>
          <small>${esc(start)} → ${esc(end)} · <span class="health-text--${h.cls}">${esc(h.health)}</span></small>
        </div>
        <div class="gantt__lane">
          <span class="gantt__today" style="left:${todayPct.toFixed(2)}%" aria-hidden="true"></span>
          <div class="gantt__bar gantt__bar--${h.cls}" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%" title="${esc(p.name)}: ${prog}% (${esc(p.status)})">
            <span class="gantt__fill" style="width:${prog}%"></span>
          </div>
          ${delayHtml}
          ${msHtml}
        </div>
      </div>`;
    }).join('');

    // If singleProject, also render milestone & task due-date rows beneath the project bar
    let extraRows = '';
    if (singleProject && items[0]) {
      const p = items[0].project;
      for (const m of p.milestones || []) {
        if (!m.targetDate) continue;
        const mMs = Date.parse(`${m.targetDate}T00:00:00Z`);
        if (Number.isNaN(mMs)) continue;
        const mPos = pctAt(mMs);
        const mCls = m.status === 'Completed' ? 'done' : (m.targetDate < today ? 'overdue' : 'pending');
        extraRows += `<div class="gantt__row gantt__row--sub">
          <div class="gantt__label">
            <span class="gantt__subname">◆ ${esc(m.title)}</span>
            <small>Target ${esc(m.targetDate)} · ${esc(m.status)}</small>
          </div>
          <div class="gantt__lane">
            <span class="gantt__today" style="left:${todayPct.toFixed(2)}%" aria-hidden="true"></span>
            <span class="gantt__ms gantt__ms--${mCls}" style="left:${mPos.toFixed(2)}%" title="${esc(m.title)}"></span>
          </div>
        </div>`;
      }
    }

    el.innerHTML = `
      <div class="gantt${compact ? ' gantt--compact' : ''}">
        <div class="gantt__header">
          <div class="gantt__label"><strong>Project / Schedule</strong></div>
          <div class="gantt__axis">${ticks}<span class="gantt__today-tag" style="left:${todayPct.toFixed(2)}%">Today</span></div>
        </div>
        <div class="gantt__body">${rowsHtml}${extraRows}</div>
        <div class="gantt__legend">
          <span><i class="gantt__swatch gantt__swatch--healthy"></i>On Track / Healthy</span>
          <span><i class="gantt__swatch gantt__swatch--risk"></i>At Risk</span>
          <span><i class="gantt__swatch gantt__swatch--critical"></i>Delayed / Overdue</span>
          <span><i class="gantt__ms-key gantt__ms-key--done"></i>Completed Milestone</span>
          <span><i class="gantt__ms-key gantt__ms-key--pending"></i>Upcoming Milestone</span>
        </div>
      </div>`;
  }

  function renderAllStatusChart(el, statusMap, total) {
    if (!el) return;
    const denom = total || 1;
    const statuses = RithHub.Schema.PROJECT_STATUSES;
    const clsFor = (s) => {
      if (s === 'On Track' || s === 'Completed') return 'healthy';
      if (s === 'At Risk') return 'risk';
      if (s === 'Delayed') return 'critical';
      if (s === 'In Progress' || s === 'Planning' || s === 'Not Started') return 'todo';
      return 'paused';
    };
    el.innerHTML = statuses.map((s) => {
      const n = statusMap[s] ?? 0;
      const pct = Math.round((n / denom) * 100);
      return `<li>
        <div class="bar__top">
          <button class="bar__link js-filter-mon-status" type="button" data-mon-status="${esc(s)}">${esc(s)}</button>
          <span class="bar__meta"><b>${n}</b><span class="bar__n">(${pct}%)</span></span>
        </div>
        <div class="bar__track"><span class="bar__fill bar__fill--${clsFor(s)}" style="width:${pct}%"></span></div>
      </li>`;
    }).join('');
  }

  function renderTeamWorkloadChart(el, projects) {
    if (!el) return;
    const byPerson = new Map();
    const today = RithHub.Monitoring.todayStr();
    for (const p of projects) {
      for (const t of p.tasks || []) {
        const name = t.assignee || 'Unassigned';
        if (!byPerson.has(name)) byPerson.set(name, { name, total: 0, done: 0, risk: 0 });
        const row = byPerson.get(name);
        row.total++;
        if (t.status === 'Completed') row.done++;
        else if (t.status === 'Blocked' || (t.dueDate && t.dueDate < today)) row.risk++;
      }
    }
    const list = [...byPerson.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)).slice(0, 7);
    if (!list.length) {
      el.innerHTML = '<li class="muted-note">No assigned tasks yet.</li>';
      return;
    }
    const max = list[0]?.total || 1;
    el.innerHTML = list.map((m) => {
      const w = Math.round((m.total / max) * 100);
      const cls = m.risk > 0 ? 'risk' : 'healthy';
      return `<li>
        <div class="bar__top">
          <span class="bar__name">${esc(m.name)}</span>
          <span class="bar__meta"><span>${m.done}/${m.total} done</span>${m.risk ? `<span class="health-pill health-pill--critical">${m.risk} risk</span>` : ''}</span>
        </div>
        <div class="bar__track"><span class="bar__fill bar__fill--${cls}" style="width:${w}%"></span></div>
      </li>`;
    }).join('');
  }

  RithHub.Charts = {
    renderHealthChart,
    renderTaskCompletionChart,
    renderProjectProgressList,
    renderGanttTimeline,
    renderAllStatusChart,
    renderTeamWorkloadChart,
  };
})();
