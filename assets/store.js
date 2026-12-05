/* RithHub · Modular Data & Repository Layer (LocalStorageAdapter, swappable with a backend API adapter). */
(() => {
  const RithHub = (window.RithHub = window.RithHub || {});

  const STORAGE_KEY = 'rithhub-monitoring-v1';

  const PROJECT_STATUSES = [
    'Planning',
    'Not Started',
    'In Progress',
    'On Track',
    'At Risk',
    'Delayed',
    'On Hold',
    'Completed',
    'Cancelled',
  ];

  const ACTIVE_PROJECT_STATUSES = new Set([
    'Planning',
    'Not Started',
    'In Progress',
    'On Track',
    'At Risk',
    'Delayed',
  ]);

  const TASK_STATUSES = ['To Do', 'In Progress', 'Review', 'Completed', 'Blocked'];
  const MILESTONE_STATUSES = ['Pending', 'In Progress', 'Completed', 'Overdue'];
  const PRIORITIES = ['Critical', 'High', 'Medium', 'Low'];
  const CATEGORIES = [
    'Software',
    'Frontend',
    'Full-stack',
    'Backend',
    'Static',
    'Bot',
    'Mobile',
    'Academic',
    'Team',
    'Personal',
    'Profile',
    'Other',
  ];

  const ACTIVITY_LABELS = {
    project_created: 'Project created',
    project_updated: 'Project updated',
    task_created: 'Task created',
    task_completed: 'Task completed',
    milestone_completed: 'Milestone completed',
    status_changed: 'Status changed',
    deadline_changed: 'Deadline changed',
  };

  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function isoDay(offsetDays = 0) {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + offsetDays);
    return d.toISOString().slice(0, 10);
  }

  function tsOf(iso) {
    if (!iso) return 0;
    const ms = Date.parse(iso);
    return Number.isNaN(ms) ? 0 : ms;
  }

  function normalizeDeployStatus(s, liveUrl = '') {
    if (s === 'Live') return 'Live';
    if (s === 'In progress' || s === 'In Progress') return 'In progress';
    if (s === 'No deploy' || s === 'Done' || s === 'Completed') return 'Completed';
    return liveUrl ? 'Live' : 'Completed';
  }

  function mapBaselineToMonitoringStatus(rawStatus, liveUrl = '') {
    if (PROJECT_STATUSES.includes(rawStatus)) return rawStatus;
    const dep = normalizeDeployStatus(rawStatus, liveUrl);
    if (dep === 'Live') return 'On Track';
    if (dep === 'In progress') return 'In Progress';
    return 'Completed';
  }

  function mapTypeToCategory(type) {
    if (!type) return 'Software';
    if (CATEGORIES.includes(type)) return type;
    return 'Software';
  }

  function computeTaskProgress(tasks, fallback = 0) {
    if (!Array.isArray(tasks) || tasks.length === 0) return fallback;
    const done = tasks.filter((t) => t.status === 'Completed').length;
    return Math.round((done / tasks.length) * 100);
  }

  function normalizeTask(t, projectId) {
    return {
      id: t.id || uid('tsk'),
      projectId: t.projectId || projectId,
      title: String(t.title ?? 'Untitled task').trim() || 'Untitled task',
      description: String(t.description ?? ''),
      assignee: String(t.assignee ?? 'RITH-1437').trim() || 'Unassigned',
      priority: PRIORITIES.includes(t.priority) ? t.priority : 'Medium',
      status: TASK_STATUSES.includes(t.status) ? t.status : 'To Do',
      dueDate: t.dueDate ? String(t.dueDate).slice(0, 10) : '',
      createdDate: t.createdDate ? String(t.createdDate).slice(0, 10) : isoDay(0),
      tags: Array.isArray(t.tags) ? t.tags.map(String).filter(Boolean) : [],
      dependencies: Array.isArray(t.dependencies) ? t.dependencies.map(String).filter(Boolean) : [],
      isDemoData: Boolean(t.isDemoData),
    };
  }

  function normalizeMilestone(m) {
    const rawStatus = MILESTONE_STATUSES.includes(m.status) ? m.status : 'Pending';
    return {
      id: m.id || uid('ms'),
      title: String(m.title ?? 'Untitled milestone').trim() || 'Untitled milestone',
      description: String(m.description ?? ''),
      targetDate: m.targetDate ? String(m.targetDate).slice(0, 10) : '',
      status: rawStatus,
      completionDate: m.completionDate ? String(m.completionDate).slice(0, 10) : '',
      relatedTaskIds: Array.isArray(m.relatedTaskIds) ? m.relatedTaskIds.map(String) : [],
      isDemoData: Boolean(m.isDemoData),
    };
  }

  function normalizeProject(raw, defaultOwner = 'RITH-1437') {
    const id = String(raw.id || uid('prj'));
    const live = raw.live ?? '';
    const deployStatus = normalizeDeployStatus(raw.deployStatus ?? raw.status, live);
    const status = PROJECT_STATUSES.includes(raw.status)
      ? raw.status
      : mapBaselineToMonitoringStatus(raw.status, live);

    const tasks = Array.isArray(raw.tasks) ? raw.tasks.map((t) => normalizeTask(t, id)) : [];
    const milestones = Array.isArray(raw.milestones) ? raw.milestones.map(normalizeMilestone) : [];

    let progress = Number.isFinite(Number(raw.progress)) ? Math.max(0, Math.min(100, Number(raw.progress))) : null;
    if (progress === null) {
      if (tasks.length > 0) progress = computeTaskProgress(tasks, 0);
      else if (status === 'Completed') progress = 100;
      else if (status === 'On Track') progress = 85;
      else if (status === 'In Progress') progress = 45;
      else if (status === 'Planning' || status === 'Not Started') progress = 10;
      else progress = 0;
    }

    const tech = Array.isArray(raw.tech) ? raw.tech.map(String).filter(Boolean) : [];
    const tags = Array.isArray(raw.tags) ? raw.tags.map(String).filter(Boolean) : [...tech];

    return {
      id,
      name: String(raw.name ?? 'Untitled project'),
      description: String(raw.description ?? ''),
      owner: String(raw.owner ?? defaultOwner),
      teamMembers: Array.isArray(raw.teamMembers) && raw.teamMembers.length
        ? raw.teamMembers.map(String).filter(Boolean)
        : [String(raw.owner ?? defaultOwner)],
      startDate: raw.startDate ? String(raw.startDate).slice(0, 10) : (raw.updated ? String(raw.updated).slice(0, 10) : ''),
      deadline: raw.deadline ? String(raw.deadline).slice(0, 10) : '',
      priority: PRIORITIES.includes(raw.priority) ? raw.priority : 'Medium',
      status,
      deployStatus,
      progress,
      autoProgress: raw.autoProgress !== false && tasks.length > 0,
      category: mapTypeToCategory(raw.category ?? raw.type),
      type: String(raw.type ?? raw.category ?? 'Other'),
      tech,
      tags,
      notes: String(raw.notes ?? ''),
      milestones,
      tasks,
      archived: Boolean(raw.archived),
      deleted: Boolean(raw.deleted),
      folder: String(raw.folder ?? ''),
      github: String(raw.github ?? ''),
      live: String(live),
      thumbnail: String(raw.thumbnail ?? ''),
      updated: raw.updated ?? new Date().toISOString(),
      private: Boolean(raw.private),
      hidden: Boolean(raw.hidden),
      pinned: Array.isArray(raw.pinned) ? raw.pinned : [],
      order: raw.order,
      isCustom: Boolean(raw.isCustom),
      isDemoData: Boolean(raw.isDemoData),
    };
  }

  // ---------- Storage Adapter (swappable with remote API later) ----------
  class LocalStorageAdapter {
    constructor(key = STORAGE_KEY) {
      this.key = key;
      this.available = this.#checkAvailable();
    }
    #checkAvailable() {
      try {
        const probe = '__rh_probe__';
        localStorage.setItem(probe, '1');
        localStorage.removeItem(probe);
        return true;
      } catch {
        return false;
      }
    }
    load() {
      const empty = {
        version: 1,
        customProjects: [],
        overrides: {},
        activities: [],
        acknowledgedAlerts: [],
        demoSeeded: false,
        demoCleared: false,
      };
      if (!this.available) return empty;
      try {
        const raw = localStorage.getItem(this.key);
        if (!raw) return empty;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return empty;
        return {
          version: 1,
          customProjects: Array.isArray(parsed.customProjects) ? parsed.customProjects : [],
          overrides: parsed.overrides && typeof parsed.overrides === 'object' ? parsed.overrides : {},
          activities: Array.isArray(parsed.activities) ? parsed.activities : [],
          acknowledgedAlerts: Array.isArray(parsed.acknowledgedAlerts) ? parsed.acknowledgedAlerts : [],
          demoSeeded: Boolean(parsed.demoSeeded),
          demoCleared: Boolean(parsed.demoCleared),
        };
      } catch {
        return empty;
      }
    }
    save(state) {
      if (!this.available) return { ok: false, error: 'Browser storage unavailable (private mode).' };
      try {
        const serialized = JSON.stringify(state);
        localStorage.setItem(this.key, serialized);
        return { ok: true, bytes: serialized.length };
      } catch (err) {
        return { ok: false, error: err?.message || 'Storage quota exceeded.' };
      }
    }
    clear() {
      if (!this.available) return;
      try { localStorage.removeItem(this.key); } catch { /* ignore */ }
    }
    info() {
      if (!this.available) return { kind: 'Memory-only (localStorage unavailable)', bytes: 0 };
      try {
        const raw = localStorage.getItem(this.key) || '';
        return { kind: 'Browser localStorage (device-local)', bytes: raw.length };
      } catch {
        return { kind: 'Browser localStorage', bytes: 0 };
      }
    }
  }

  // ---------- Repository ----------
  class ProjectRepository {
    constructor(adapter = new LocalStorageAdapter()) {
      this.adapter = adapter;
      this.state = this.adapter.load();
      this.baseline = [];
      this.githubUser = 'RITH-1437';
      this.listeners = new Set();
      this.onPersist = null;
    }

    subscribe(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    }

    #notify() {
      for (const fn of this.listeners) {
        try { fn(this); } catch { /* listener error isolated */ }
      }
    }

    #persist() {
      const res = this.adapter.save(this.state);
      if (res?.ok !== false && typeof this.onPersist === 'function') {
        try { this.onPersist(this.state); } catch { /* sync errors never block local saves */ }
      }
      this.#notify();
      return res;
    }

    /** Replace local state with an authoritative state received over WebSocket. */
    applyRemoteState(next) {
      if (!next || typeof next !== 'object') return false;
      this.state = {
        version: 1,
        customProjects: Array.isArray(next.customProjects) ? next.customProjects : [],
        overrides: next.overrides && typeof next.overrides === 'object' ? next.overrides : {},
        activities: Array.isArray(next.activities) ? next.activities : [],
        acknowledgedAlerts: Array.isArray(next.acknowledgedAlerts) ? next.acknowledgedAlerts : [],
        demoSeeded: Boolean(next.demoSeeded),
        demoCleared: Boolean(next.demoCleared),
      };
      this.adapter.save(this.state);
      this.#notify();
      return true;
    }

    init(baselineProjects = [], githubUser = 'RITH-1437') {
      this.githubUser = githubUser || 'RITH-1437';
      this.baseline = Array.isArray(baselineProjects) ? baselineProjects : [];
      if (!this.state.demoSeeded && !this.state.demoCleared && this.baseline.length > 0) {
        this.#seedDemoMonitoringData();
      }
      return this.getProjects();
    }

    #seedDemoMonitoringData() {
      const visible = this.baseline.filter((p) => !p.hidden);
      const pick = (id) => visible.find((p) => p.id === id) || null;
      const inProg = visible.filter((p) => normalizeDeployStatus(p.status, p.live) === 'In progress');
      const liveOnes = visible.filter((p) => normalizeDeployStatus(p.status, p.live) === 'Live');

      const targets = [
        pick('rithhub-dashboard') || liveOnes[0],
        inProg[0],
        inProg[1],
        liveOnes[1],
        pick('myservice') || liveOnes[2],
      ].filter(Boolean);

      const seenIds = new Set();
      const uniqueTargets = targets.filter((p) => (seenIds.has(p.id) ? false : seenIds.add(p.id)));

      const plans = [
        {
          status: 'On Track',
          priority: 'High',
          startOffset: -18,
          deadlineOffset: 12,
          category: 'Software',
          team: ['RITH-1437', 'Sokha', 'Dara'],
          notes: 'Centralizing all RithHub repositories with deterministic health monitoring, milestones, and Gantt timeline.',
          tasks: [
            { title: 'Audit live site and fix broken thumbnails', status: 'Completed', priority: 'High', dueOffset: -2, assignee: 'RITH-1437' },
            { title: 'Implement project health risk engine', status: 'Completed', priority: 'High', dueOffset: 0, assignee: 'Sokha' },
            { title: 'Build Gantt timeline & milestone markers', status: 'In Progress', priority: 'Medium', dueOffset: 4, assignee: 'Dara' },
            { title: 'Verify mobile 320px–390px responsiveness', status: 'Review', priority: 'High', dueOffset: 6, assignee: 'RITH-1437' },
          ],
          milestones: [
            { title: 'Phase 1–4 QA Audit & Bug Fixes', targetOffset: -1, status: 'Completed', completionOffset: -1 },
            { title: 'Monitoring Dashboard v2.0 Release', targetOffset: 10, status: 'In Progress' },
          ],
        },
        {
          status: 'At Risk',
          priority: 'Critical',
          startOffset: -30,
          deadlineOffset: 4,
          category: 'Full-stack',
          team: ['RITH-1437', 'Lina'],
          notes: 'Core workflows implemented; pending integration verification before final release.',
          tasks: [
            { title: 'Finalize API endpoint schema', status: 'Completed', priority: 'High', dueOffset: -10, assignee: 'Lina' },
            { title: 'Resolve auth token refresh edge case', status: 'Blocked', priority: 'Critical', dueOffset: -2, assignee: 'RITH-1437' },
            { title: 'Run end-to-end smoke suite', status: 'To Do', priority: 'High', dueOffset: 2, assignee: 'Lina' },
          ],
          milestones: [
            { title: 'Beta Feature Freeze', targetOffset: -3, status: 'Overdue' },
            { title: 'Production Deployment', targetOffset: 4, status: 'Pending' },
          ],
        },
        {
          status: 'Delayed',
          priority: 'High',
          startOffset: -40,
          deadlineOffset: -3,
          category: 'Software',
          team: ['RITH-1437'],
          notes: 'Deadline passed while awaiting final polish and test coverage.',
          tasks: [
            { title: 'Complete core module refactor', status: 'In Progress', priority: 'High', dueOffset: -4, assignee: 'RITH-1437' },
            { title: 'Write README deployment guide', status: 'To Do', priority: 'Low', dueOffset: 3, assignee: 'RITH-1437' },
          ],
          milestones: [
            { title: 'v1.0 Milestone Sign-off', targetOffset: -3, status: 'Overdue' },
          ],
        },
        {
          status: 'On Track',
          priority: 'Medium',
          startOffset: -22,
          deadlineOffset: 18,
          category: 'Frontend',
          team: ['RITH-1437', 'Vanna'],
          notes: 'Live deployment healthy; planning next UI performance pass.',
          tasks: [
            { title: 'Optimize image assets & lazy loading', status: 'Completed', priority: 'Medium', dueOffset: -5, assignee: 'Vanna' },
            { title: 'Add keyboard shortcuts guide', status: 'In Progress', priority: 'Low', dueOffset: 8, assignee: 'RITH-1437' },
          ],
          milestones: [
            { title: 'Performance Pass', targetOffset: 14, status: 'In Progress' },
          ],
        },
        {
          status: 'On Hold',
          priority: 'Low',
          startOffset: -45,
          deadlineOffset: 30,
          category: 'Personal',
          team: ['RITH-1437'],
          notes: 'Paused temporarily while prioritizing core portfolio & academic deliverables.',
          tasks: [
            { title: 'Review backlog feature requests', status: 'To Do', priority: 'Low', dueOffset: 15, assignee: 'RITH-1437' },
          ],
          milestones: [
            { title: 'Resume Sprint Kickoff', targetOffset: 25, status: 'Pending' },
          ],
        },
      ];

      uniqueTargets.forEach((proj, idx) => {
        const plan = plans[idx % plans.length];
        const t1Id = uid('tsk');
        const tasks = plan.tasks.map((t, ti) => ({
          id: ti === 0 ? t1Id : uid('tsk'),
          projectId: proj.id,
          title: t.title,
          description: 'Sample demo monitoring task (editable or clearable in Data Settings).',
          assignee: t.assignee,
          priority: t.priority,
          status: t.status,
          dueDate: isoDay(t.dueOffset),
          createdDate: isoDay(plan.startOffset),
          tags: ['demo'],
          dependencies: ti === 2 && plan.tasks.length > 2 ? [t1Id] : [],
          isDemoData: true,
        }));

        const milestones = plan.milestones.map((m, mi) => ({
          id: uid('ms'),
          title: m.title,
          description: 'Sample demo milestone.',
          targetDate: isoDay(m.targetOffset),
          status: m.status,
          completionDate: m.completionOffset !== undefined ? isoDay(m.completionOffset) : '',
          relatedTaskIds: tasks[mi] ? [tasks[mi].id] : [],
          isDemoData: true,
        }));

        this.state.overrides[proj.id] = {
          ...(this.state.overrides[proj.id] || {}),
          status: plan.status,
          priority: plan.priority,
          owner: this.githubUser,
          teamMembers: plan.team,
          startDate: isoDay(plan.startOffset),
          deadline: isoDay(plan.deadlineOffset),
          category: plan.category,
          notes: plan.notes,
          tasks,
          milestones,
          progress: computeTaskProgress(tasks, 50),
          autoProgress: true,
          isDemoData: true,
        };
      });

      // Add one clearly labeled Demo Academic project so Academic/Team monitoring is showcased immediately
      const demoProjId = 'demo-academic-research-hub';
      if (!this.state.customProjects.some((p) => p.id === demoProjId)) {
        const dt1 = uid('tsk'), dt2 = uid('tsk'), dt3 = uid('tsk');
        this.state.customProjects.push({
          id: demoProjId,
          name: 'Academic Capstone Tracker (Demo)',
          description: 'Sample academic team project demonstrating milestone tracking, dependencies, and deadline monitoring.',
          owner: this.githubUser,
          teamMembers: [this.githubUser, 'Nita', 'Kosal'],
          startDate: isoDay(-14),
          deadline: isoDay(5),
          priority: 'High',
          status: 'In Progress',
          progress: 67,
          autoProgress: true,
          category: 'Academic',
          type: 'Academic',
          tech: ['Python', 'FastAPI', 'PostgreSQL'],
          tags: ['Academic', 'Capstone', 'Demo'],
          notes: 'Demo data: Edit or delete anytime, or use Data & Backup -> Clear demo data.',
          tasks: [
            { id: dt1, projectId: demoProjId, title: 'Literature review & system architecture', description: 'Finalize thesis chapter 2 & ERD.', assignee: 'Nita', priority: 'High', status: 'Completed', dueDate: isoDay(-5), createdDate: isoDay(-14), tags: ['docs'], dependencies: [], isDemoData: true },
            { id: dt2, projectId: demoProjId, title: 'Implement telemetry ingestion API', description: 'FastAPI endpoint with validation.', assignee: this.githubUser, priority: 'Critical', status: 'Completed', dueDate: isoDay(-1), createdDate: isoDay(-10), tags: ['backend'], dependencies: [dt1], isDemoData: true },
            { id: dt3, projectId: demoProjId, title: 'Prepare final defense slide deck', description: 'Include live dashboard screenshots.', assignee: 'Kosal', priority: 'High', status: 'In Progress', dueDate: isoDay(3), createdDate: isoDay(-4), tags: ['presentation'], dependencies: [dt2], isDemoData: true },
          ],
          milestones: [
            { id: uid('ms'), title: 'Architecture Approval', description: 'Advisor sign-off', targetDate: isoDay(-5), status: 'Completed', completionDate: isoDay(-5), relatedTaskIds: [dt1], isDemoData: true },
            { id: uid('ms'), title: 'Final Defense Submission', description: 'Submit full report and demo', targetDate: isoDay(5), status: 'In Progress', completionDate: '', relatedTaskIds: [dt2, dt3], isDemoData: true },
          ],
          updated: new Date().toISOString(),
          isCustom: true,
          isDemoData: true,
        });
      }

      this.state.activities.unshift(
        {
          id: uid('act'),
          projectId: demoProjId,
          type: 'project_created',
          summary: 'Seeded sample monitoring data (Demo)',
          detail: 'Tasks, milestones, and deadlines added for demonstration.',
          timestamp: new Date().toISOString(),
          actor: 'System (Demo)',
          isDemoData: true,
        },
        {
          id: uid('act'),
          projectId: uniqueTargets[0]?.id || demoProjId,
          type: 'milestone_completed',
          summary: 'Completed Phase 1–4 QA Audit & Bug Fixes',
          detail: uniqueTargets[0]?.name || 'RithHub',
          timestamp: new Date(Date.now() - 3600 * 1000 * 4).toISOString(),
          actor: this.githubUser,
          isDemoData: true,
        }
      );

      this.state.demoSeeded = true;
      this.adapter.save(this.state);
    }

    getProjects({ includeHidden = false, includeArchived = false, includeDeleted = false } = {}) {
      const baseIds = new Set();
      const merged = [];

      for (const b of this.baseline) {
        baseIds.add(b.id);
        const ov = this.state.overrides[b.id];
        const raw = ov ? { ...b, ...ov } : b;
        // Preserve freshly synced GitHub live URL / description if override didn't explicitly replace it
        const p = normalizeProject(raw, this.githubUser);
        if (!includeDeleted && p.deleted) continue;
        if (!includeHidden && p.hidden) continue;
        if (!includeArchived && p.archived) continue;
        merged.push(p);
      }

      for (const c of this.state.customProjects) {
        if (baseIds.has(c.id)) continue;
        const p = normalizeProject({ ...c, isCustom: true }, this.githubUser);
        if (!includeDeleted && p.deleted) continue;
        if (!includeHidden && p.hidden) continue;
        if (!includeArchived && p.archived) continue;
        merged.push(p);
      }

      return merged;
    }

    getProjectById(id) {
      return this.getProjects({ includeHidden: true, includeArchived: true, includeDeleted: false }).find((p) => p.id === id) || null;
    }

    getActivities(projectId = null) {
      const logged = (this.state.activities || []).slice();
      // Also synthesize baseline project updates from projects.json for projects without logged events
      const seenProjects = new Set(logged.map((a) => a.projectId));
      const allProjects = this.getProjects({ includeHidden: false, includeArchived: true });
      const synthesized = [];
      for (const p of allProjects) {
        if (!seenProjects.has(p.id) && p.updated) {
          synthesized.push({
            id: `sync_${p.id}`,
            projectId: p.id,
            type: 'project_updated',
            summary: `${p.name} synced (${p.status})`,
            detail: p.description ? p.description.slice(0, 90) : p.category,
            timestamp: p.updated,
            actor: p.owner || this.githubUser,
            synthetic: true,
          });
        }
      }
      const combined = [...logged, ...synthesized]
        .filter((a) => !projectId || a.projectId === projectId)
        .sort((a, b) => tsOf(b.timestamp) - tsOf(a.timestamp));
      return combined;
    }

    getAcknowledgedAlerts() {
      return new Set(this.state.acknowledgedAlerts || []);
    }

    #logActivity(projectId, type, summary, detail = '') {
      this.state.activities.unshift({
        id: uid('act'),
        projectId,
        type,
        summary,
        detail,
        timestamp: new Date().toISOString(),
        actor: this.githubUser,
      });
      if (this.state.activities.length > 300) {
        this.state.activities = this.state.activities.slice(0, 300);
      }
    }

    #saveProjectPatch(id, patch) {
      const isCustom = this.state.customProjects.some((c) => c.id === id);
      if (isCustom) {
        this.state.customProjects = this.state.customProjects.map((c) => (c.id === id ? { ...c, ...patch } : c));
      } else {
        this.state.overrides[id] = { ...(this.state.overrides[id] || {}), ...patch };
      }
    }

    createProject(data) {
      const baseSlug = String(data.name || 'project')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'project';
      const existingIds = new Set(this.getProjects({ includeHidden: true, includeArchived: true, includeDeleted: true }).map((p) => p.id));
      let id = (data.id || baseSlug).trim();
      let n = 2;
      while (existingIds.has(id)) id = `${baseSlug}-${n++}`;

      const nowIso = new Date().toISOString();
      const proj = normalizeProject({
        ...data,
        id,
        updated: nowIso,
        isCustom: true,
        isDemoData: false,
      }, this.githubUser);

      this.state.customProjects.unshift(proj);
      this.#logActivity(proj.id, 'project_created', `Created project "${proj.name}"`, `${proj.category} · ${proj.status}`);
      this.#persist();
      return proj;
    }

    updateProject(id, patch) {
      const prev = this.getProjectById(id);
      if (!prev) return null;

      const nowIso = new Date().toISOString();
      const nextPatch = { ...patch, updated: nowIso, isDemoData: false };
      if (patch.status && patch.status !== prev.status) {
        this.#logActivity(id, 'status_changed', `Status changed: ${prev.status} → ${patch.status}`, prev.name);
      }
      if (patch.deadline !== undefined && patch.deadline !== prev.deadline) {
        this.#logActivity(id, 'deadline_changed', `Deadline changed: ${prev.deadline || 'none'} → ${patch.deadline || 'none'}`, prev.name);
      }
      if (!patch.status && patch.deadline === undefined) {
        this.#logActivity(id, 'project_updated', `Updated "${patch.name || prev.name}"`, patch.notes !== undefined && patch.notes !== prev.notes ? 'Updated project notes' : 'Details modified');
      }

      this.#saveProjectPatch(id, nextPatch);
      this.#persist();
      return this.getProjectById(id);
    }

    archiveProject(id, archived = true) {
      const prev = this.getProjectById(id);
      if (!prev) return null;
      this.#saveProjectPatch(id, { archived: Boolean(archived), updated: new Date().toISOString() });
      this.#logActivity(id, 'project_updated', archived ? `Archived "${prev.name}"` : `Restored "${prev.name}" from archive`, prev.status);
      this.#persist();
      return this.getProjectById(id);
    }

    deleteProject(id) {
      const prev = this.getProjectById(id);
      if (!prev) return false;
      const isCustom = this.state.customProjects.some((c) => c.id === id);
      if (isCustom) {
        this.state.customProjects = this.state.customProjects.filter((c) => c.id !== id);
      } else {
        this.state.overrides[id] = { ...(this.state.overrides[id] || {}), deleted: true };
      }
      this.#logActivity(id, 'project_updated', `Deleted project "${prev.name}"`, '');
      this.#persist();
      return true;
    }

    addTask(projectId, taskData) {
      const proj = this.getProjectById(projectId);
      if (!proj) return null;
      const task = normalizeTask({ ...taskData, projectId, createdDate: isoDay(0), isDemoData: false }, projectId);
      const tasks = [task, ...proj.tasks];
      const patch = { tasks, updated: new Date().toISOString() };
      if (proj.autoProgress !== false) patch.progress = computeTaskProgress(tasks, proj.progress);
      this.#saveProjectPatch(projectId, patch);
      this.#logActivity(projectId, 'task_created', `Added task "${task.title}"`, `${proj.name} · ${task.priority}`);
      this.#persist();
      return task;
    }

    updateTask(projectId, taskId, patchData) {
      const proj = this.getProjectById(projectId);
      if (!proj) return null;
      const oldTask = proj.tasks.find((t) => t.id === taskId);
      if (!oldTask) return null;

      // Support moving task to another project if projectId changed
      if (patchData.projectId && patchData.projectId !== projectId) {
        const destProj = this.getProjectById(patchData.projectId);
        if (destProj) {
          const remaining = proj.tasks.filter((t) => t.id !== taskId);
          const moved = normalizeTask({ ...oldTask, ...patchData, isDemoData: false }, destProj.id);
          const destTasks = [moved, ...destProj.tasks];
          this.#saveProjectPatch(projectId, {
            tasks: remaining,
            ...(proj.autoProgress !== false ? { progress: computeTaskProgress(remaining, proj.progress) } : {}),
            updated: new Date().toISOString(),
          });
          this.#saveProjectPatch(destProj.id, {
            tasks: destTasks,
            ...(destProj.autoProgress !== false ? { progress: computeTaskProgress(destTasks, destProj.progress) } : {}),
            updated: new Date().toISOString(),
          });
          this.#logActivity(destProj.id, 'task_created', `Moved task "${moved.title}" to ${destProj.name}`, '');
          this.#persist();
          return moved;
        }
      }

      const nextTask = normalizeTask({ ...oldTask, ...patchData, projectId, isDemoData: false }, projectId);
      const tasks = proj.tasks.map((t) => (t.id === taskId ? nextTask : t));
      const patch = { tasks, updated: new Date().toISOString() };
      if (proj.autoProgress !== false) patch.progress = computeTaskProgress(tasks, proj.progress);
      this.#saveProjectPatch(projectId, patch);

      if (oldTask.status !== 'Completed' && nextTask.status === 'Completed') {
        this.#logActivity(projectId, 'task_completed', `Completed task "${nextTask.title}"`, proj.name);
      } else {
        this.#logActivity(projectId, 'project_updated', `Updated task "${nextTask.title}"`, `${nextTask.status} · ${proj.name}`);
      }
      this.#persist();
      return nextTask;
    }

    deleteTask(projectId, taskId) {
      const proj = this.getProjectById(projectId);
      if (!proj) return false;
      const target = proj.tasks.find((t) => t.id === taskId);
      if (!target) return false;
      const tasks = proj.tasks
        .filter((t) => t.id !== taskId)
        .map((t) => ({ ...t, dependencies: t.dependencies.filter((d) => d !== taskId) }));
      const milestones = proj.milestones.map((m) => ({
        ...m,
        relatedTaskIds: m.relatedTaskIds.filter((tid) => tid !== taskId),
      }));
      const patch = { tasks, milestones, updated: new Date().toISOString() };
      if (proj.autoProgress !== false) patch.progress = computeTaskProgress(tasks, proj.progress);
      this.#saveProjectPatch(projectId, patch);
      this.#logActivity(projectId, 'project_updated', `Deleted task "${target.title}"`, proj.name);
      this.#persist();
      return true;
    }

    addMilestone(projectId, msData) {
      const proj = this.getProjectById(projectId);
      if (!proj) return null;
      const ms = normalizeMilestone({ ...msData, isDemoData: false });
      const milestones = [...proj.milestones, ms];
      this.#saveProjectPatch(projectId, { milestones, updated: new Date().toISOString() });
      this.#logActivity(projectId, 'project_updated', `Added milestone "${ms.title}"`, `${proj.name} · Target ${ms.targetDate || 'TBD'}`);
      this.#persist();
      return ms;
    }

    updateMilestone(projectId, msId, patchData) {
      const proj = this.getProjectById(projectId);
      if (!proj) return null;
      const oldMs = proj.milestones.find((m) => m.id === msId);
      if (!oldMs) return null;
      const completionDate =
        patchData.status === 'Completed'
          ? (patchData.completionDate || oldMs.completionDate || isoDay(0))
          : (patchData.status && patchData.status !== 'Completed' ? '' : (patchData.completionDate ?? oldMs.completionDate));
      const nextMs = normalizeMilestone({ ...oldMs, ...patchData, completionDate, isDemoData: false });
      const milestones = proj.milestones.map((m) => (m.id === msId ? nextMs : m));
      this.#saveProjectPatch(projectId, { milestones, updated: new Date().toISOString() });

      if (oldMs.status !== 'Completed' && nextMs.status === 'Completed') {
        this.#logActivity(projectId, 'milestone_completed', `Completed milestone "${nextMs.title}"`, proj.name);
      } else {
        this.#logActivity(projectId, 'project_updated', `Updated milestone "${nextMs.title}"`, proj.name);
      }
      this.#persist();
      return nextMs;
    }

    deleteMilestone(projectId, msId) {
      const proj = this.getProjectById(projectId);
      if (!proj) return false;
      const target = proj.milestones.find((m) => m.id === msId);
      if (!target) return false;
      const milestones = proj.milestones.filter((m) => m.id !== msId);
      this.#saveProjectPatch(projectId, { milestones, updated: new Date().toISOString() });
      this.#logActivity(projectId, 'project_updated', `Removed milestone "${target.title}"`, proj.name);
      this.#persist();
      return true;
    }

    acknowledgeAlert(alertId) {
      const set = new Set(this.state.acknowledgedAlerts || []);
      set.add(alertId);
      this.state.acknowledgedAlerts = [...set];
      this.#persist();
    }

    clearAcknowledgedAlerts() {
      this.state.acknowledgedAlerts = [];
      this.#persist();
    }

    clearDemoData() {
      this.state.customProjects = this.state.customProjects.filter((p) => !p.isDemoData);
      for (const [id, ov] of Object.entries(this.state.overrides)) {
        if (ov.isDemoData) {
          delete this.state.overrides[id];
        } else {
          if (Array.isArray(ov.tasks)) ov.tasks = ov.tasks.filter((t) => !t.isDemoData);
          if (Array.isArray(ov.milestones)) ov.milestones = ov.milestones.filter((m) => !m.isDemoData);
        }
      }
      this.state.activities = this.state.activities.filter((a) => !a.isDemoData);
      this.state.demoSeeded = false;
      this.state.demoCleared = true;
      this.#persist();
    }

    restoreDemoData() {
      this.state.demoSeeded = false;
      this.state.demoCleared = false;
      this.#seedDemoMonitoringData();
      this.#persist();
    }

    resetAll() {
      this.adapter.clear();
      this.state = this.adapter.load();
      this.state.demoCleared = true;
      this.#persist();
    }

    exportState() {
      return JSON.stringify({
        exportedAt: new Date().toISOString(),
        app: 'RithHub Monitoring',
        version: 1,
        state: this.state,
      }, null, 2);
    }

    importState(jsonText) {
      const parsed = JSON.parse(jsonText);
      const next = parsed?.state || parsed;
      if (!next || typeof next !== 'object' || (!Array.isArray(next.customProjects) && typeof next.overrides !== 'object')) {
        throw new Error('Invalid RithHub backup JSON.');
      }
      this.state = {
        version: 1,
        customProjects: Array.isArray(next.customProjects) ? next.customProjects : [],
        overrides: next.overrides && typeof next.overrides === 'object' ? next.overrides : {},
        activities: Array.isArray(next.activities) ? next.activities : [],
        acknowledgedAlerts: Array.isArray(next.acknowledgedAlerts) ? next.acknowledgedAlerts : [],
        demoSeeded: Boolean(next.demoSeeded),
        demoCleared: Boolean(next.demoCleared),
      };
      return this.#persist();
    }

    hasDemoData() {
      return (
        this.state.customProjects.some((p) => p.isDemoData) ||
        Object.values(this.state.overrides).some((o) => o.isDemoData)
      );
    }
  }

  RithHub.Schema = {
    PROJECT_STATUSES,
    ACTIVE_PROJECT_STATUSES,
    TASK_STATUSES,
    MILESTONE_STATUSES,
    PRIORITIES,
    CATEGORIES,
    ACTIVITY_LABELS,
    tsOf,
    isoDay,
    uid,
    normalizeDeployStatus,
    computeTaskProgress,
  };
  RithHub.LocalStorageAdapter = LocalStorageAdapter;
  RithHub.ProjectRepository = ProjectRepository;
})();
