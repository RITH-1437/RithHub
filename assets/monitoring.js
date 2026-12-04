/* RithHub · Deterministic Project Health, Overview Metrics & Alerting Engine */
(() => {
  const RithHub = (window.RithHub = window.RithHub || {});

  const HEALTH_RULES = [
    {
      code: 'missed_deadline',
      title: 'Missed Deadline',
      severity: 'critical',
      description: 'Active project deadline is earlier than today without Completed or Cancelled status.',
    },
    {
      code: 'overdue_milestones',
      title: 'Overdue Milestones',
      severity: 'critical',
      description: 'One or more milestones passed their target date and are not Completed.',
    },
    {
      code: 'overdue_tasks',
      title: 'Overdue Tasks',
      severity: 'warning',
      description: 'One or more tasks passed their due date without Completed status (2+ overdue escalates to Critical).',
    },
    {
      code: 'low_progress',
      title: 'Low Progress vs Schedule',
      severity: 'warning',
      description: 'Elapsed schedule is >= 50% and completion lags by >= 25 points, or deadline is <= 7 days away with < 75% progress.',
    },
    {
      code: 'progress_band',
      title: 'Progress Health Bands',
      severity: 'warning',
      description: 'Completion 80–100% is Healthy, 50–79% is At Risk (warning), and below 50% is Critical (unhealthy). Other risks can still lower the result.',
    },
    {
      code: 'blocked_tasks',
      title: 'Blocked Tasks',
      severity: 'warning',
      description: 'At least one task is marked Blocked and needs unblocking.',
    },
    {
      code: 'stale_updates',
      title: 'Lack of Recent Updates',
      severity: 'info',
      description: 'Active project with tasks/deadline has not been updated in over 14 days.',
    },
  ];

  function todayStr(now = new Date()) {
    const d = new Date(now);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function daysBetween(aStr, bStr) {
    if (!aStr || !bStr) return null;
    const a = Date.parse(`${aStr.slice(0, 10)}T00:00:00Z`);
    const b = Date.parse(`${bStr.slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(a) || Number.isNaN(b)) return null;
    return Math.round((b - a) / 86400000);
  }

  function evaluateProjectHealth(project, now = new Date()) {
    const today = todayStr(now);
    const status = project.status || 'In Progress';
    const tasks = Array.isArray(project.tasks) ? project.tasks : [];
    const milestones = Array.isArray(project.milestones) ? project.milestones : [];
    const progress = Math.max(0, Math.min(100, Number(project.progress) || 0));

    if (status === 'Completed') {
      return { health: 'Completed', cls: 'healthy', score: 100, isOverdue: false, isAtRisk: false, reasons: [] };
    }
    if (status === 'Cancelled' || status === 'On Hold') {
      return { health: status, cls: 'paused', score: 70, isOverdue: false, isAtRisk: false, reasons: [] };
    }

    const reasons = [];
    let score = 100;
    let isOverdue = false;

    // Explicit manual status risk flags
    if (status === 'Delayed') {
      isOverdue = true;
      score -= 35;
      reasons.push({ code: 'status_delayed', severity: 'critical', message: 'Project status is explicitly marked Delayed.' });
    } else if (status === 'At Risk') {
      score -= 25;
      reasons.push({ code: 'status_at_risk', severity: 'warning', message: 'Project status is explicitly marked At Risk.' });
    }

    // Rule 1: Missed deadline
    if (project.deadline) {
      const diff = daysBetween(today, project.deadline);
      if (diff !== null && diff < 0) {
        isOverdue = true;
        score -= 35;
        reasons.push({
          code: 'missed_deadline',
          severity: 'critical',
          message: `Missed deadline (${project.deadline}) by ${Math.abs(diff)} day${Math.abs(diff) === 1 ? '' : 's'}.`,
        });
      }
    }

    // Rule 2: Overdue milestones
    const overdueMs = milestones.filter((m) => m.status !== 'Completed' && m.targetDate && m.targetDate < today);
    if (overdueMs.length > 0) {
      score -= Math.min(30, overdueMs.length * 15);
      reasons.push({
        code: 'overdue_milestones',
        severity: 'critical',
        message: `${overdueMs.length} overdue milestone${overdueMs.length === 1 ? '' : 's'} (${overdueMs[0].title}).`,
      });
    }

    // Rule 3: Overdue tasks
    const overdueTasks = tasks.filter((t) => t.status !== 'Completed' && t.dueDate && t.dueDate < today);
    if (overdueTasks.length > 0) {
      score -= Math.min(30, overdueTasks.length * 10);
      reasons.push({
        code: 'overdue_tasks',
        severity: overdueTasks.length >= 2 ? 'critical' : 'warning',
        message: `${overdueTasks.length} overdue task${overdueTasks.length === 1 ? '' : 's'} past due date.`,
      });
    }

    // Rule 4: Blocked tasks
    const blockedTasks = tasks.filter((t) => t.status === 'Blocked');
    if (blockedTasks.length > 0) {
      score -= Math.min(20, blockedTasks.length * 10);
      reasons.push({
        code: 'blocked_tasks',
        severity: 'warning',
        message: `${blockedTasks.length} blocked task${blockedTasks.length === 1 ? '' : 's'} (${blockedTasks[0].title}).`,
      });
    }

    // Rule 5: Low progress vs elapsed schedule
    if (project.startDate && project.deadline && project.deadline > project.startDate) {
      const totalSpan = daysBetween(project.startDate, project.deadline);
      const elapsed = daysBetween(project.startDate, today);
      const remaining = daysBetween(today, project.deadline);
      if (totalSpan > 0 && elapsed !== null && elapsed > 0) {
        const elapsedPct = Math.min(100, Math.round((elapsed / totalSpan) * 100));
        if (remaining !== null && remaining >= 0 && remaining <= 7 && progress < 75) {
          score -= 20;
          reasons.push({
            code: 'low_progress',
            severity: 'warning',
            message: `Deadline in ${remaining}d with ${progress}% progress (< 75% target).`,
          });
        } else if (elapsedPct >= 50 && progress < elapsedPct - 25) {
          score -= 18;
          reasons.push({
            code: 'low_progress',
            severity: 'warning',
            message: `Progress (${progress}%) lags elapsed schedule (${elapsedPct}%).`,
          });
        }
      }
    }

    // Rule 6: Lack of recent updates (> 14 days) for actively monitored projects
    const hasMonitoringWork = tasks.length > 0 || milestones.length > 0 || Boolean(project.deadline);
    if (hasMonitoringWork && project.updated) {
      const updTs = Date.parse(project.updated);
      if (!Number.isNaN(updTs)) {
        const daysIdle = Math.floor((now.getTime() - updTs) / 86400000);
        if (daysIdle > 14) {
          score -= 12;
          reasons.push({
            code: 'stale_updates',
            severity: 'info',
            message: `No recorded updates in ${daysIdle} days.`,
          });
        }
      }
    }

    // Rule 7: Progress health bands
    // 80–100% = Healthy, 50–79% = At Risk (warning), below 50% = Critical (unhealthy).
    // These bands set the minimum severity; other risks can still make the project worse.
    if (progress < 50) {
      score -= 40;
      reasons.push({
        code: 'progress_band',
        severity: 'critical',
        message: `Progress is ${progress}% — below 50% is unhealthy.`,
      });
    } else if (progress < 80) {
      score -= 15;
      reasons.push({
        code: 'progress_band',
        severity: 'warning',
        message: `Progress is ${progress}% — 50–79% needs attention.`,
      });
    }

    score = Math.max(0, Math.min(100, score));
    const hasCritical = reasons.some((r) => r.severity === 'critical');
    const hasWarning = reasons.some((r) => r.severity === 'warning' || r.severity === 'info');

    let health = 'Healthy';
    let cls = 'healthy';
    if (hasCritical || score < 60) {
      health = 'Critical';
      cls = 'critical';
    } else if (hasWarning || score < 85) {
      health = 'At Risk';
      cls = 'risk';
    }

    return {
      health,
      cls,
      score,
      isOverdue,
      isAtRisk: health === 'At Risk' || health === 'Critical',
      reasons,
    };
  }

  function computeOverviewStats(projects, now = new Date()) {
    const ACTIVE = RithHub.Schema.ACTIVE_PROJECT_STATUSES;
    const statusMap = {};
    for (const s of RithHub.Schema.PROJECT_STATUSES) statusMap[s] = 0;

    const healthMap = { Healthy: 0, 'At Risk': 0, Critical: 0, Completed: 0, Paused: 0 };
    const taskStatusMap = { 'To Do': 0, 'In Progress': 0, Review: 0, Completed: 0, Blocked: 0 };

    let activeCount = 0;
    let completedCount = 0;
    let onHoldCount = 0;
    let atRiskCount = 0;
    let overdueCount = 0;
    let totalTasks = 0;
    let completedTasks = 0;
    let progressSum = 0;

    for (const p of projects) {
      const s = p.status || 'In Progress';
      statusMap[s] = (statusMap[s] ?? 0) + 1;

      if (ACTIVE.has(s)) activeCount++;
      if (s === 'Completed') completedCount++;
      if (s === 'On Hold') onHoldCount++;

      const evalRes = p._health || evaluateProjectHealth(p, now);
      if (evalRes.isAtRisk) atRiskCount++;
      if (evalRes.isOverdue) overdueCount++;

      if (evalRes.health === 'Healthy') healthMap.Healthy++;
      else if (evalRes.health === 'At Risk') healthMap['At Risk']++;
      else if (evalRes.health === 'Critical') healthMap.Critical++;
      else if (evalRes.health === 'Completed') healthMap.Completed++;
      else healthMap.Paused++;

      progressSum += Number(p.progress) || 0;

      for (const t of p.tasks || []) {
        totalTasks++;
        taskStatusMap[t.status] = (taskStatusMap[t.status] ?? 0) + 1;
        if (t.status === 'Completed') completedTasks++;
      }
    }

    const pendingTasks = Math.max(0, totalTasks - completedTasks);
    const overallCompletion = totalTasks > 0
      ? Math.round((completedTasks / totalTasks) * 100)
      : (projects.length > 0 ? Math.round(progressSum / projects.length) : 0);

    return {
      totalProjects: projects.length,
      activeProjects: activeCount,
      completedProjects: completedCount,
      onHoldProjects: onHoldCount,
      atRiskProjects: atRiskCount,
      overdueProjects: overdueCount,
      totalTasks,
      completedTasks,
      pendingTasks,
      overallCompletion,
      statusMap,
      healthMap,
      taskStatusMap,
    };
  }

  function generateAlerts(projects, acknowledgedSet = new Set(), now = new Date()) {
    const today = todayStr(now);
    const alerts = [];

    for (const p of projects) {
      const h = p._health || evaluateProjectHealth(p, now);

      // 1. Delayed projects
      if (h.isOverdue) {
        const diff = p.deadline ? daysBetween(today, p.deadline) : null;
        const id = `delayed:${p.id}`;
        alerts.push({
          id,
          category: 'Delayed Project',
          severity: 'critical',
          title: `${p.name} is delayed`,
          message: diff !== null && diff < 0
            ? `Deadline (${p.deadline}) passed ${Math.abs(diff)}d ago (${p.progress}% complete).`
            : `Marked Delayed (${p.progress}% complete).`,
          projectId: p.id,
          projectName: p.name,
          targetTab: 'overview',
          date: p.deadline || p.updated || today,
          acknowledged: acknowledgedSet.has(id),
        });
      }

      // 2. Projects at risk (non-overdue risk reasons or combined)
      if (h.isAtRisk && !h.isOverdue) {
        const id = `risk:${p.id}:${h.health}`;
        alerts.push({
          id,
          category: 'Project At Risk',
          severity: h.health === 'Critical' ? 'critical' : 'warning',
          title: `${p.name} is ${h.health}`,
          message: h.reasons.map((r) => r.message).slice(0, 2).join(' '),
          projectId: p.id,
          projectName: p.name,
          targetTab: 'overview',
          date: p.deadline || p.updated || today,
          acknowledged: acknowledgedSet.has(id),
        });
      }

      // 3. Upcoming project deadline (within 7 days)
      if (p.deadline && p.status !== 'Completed' && p.status !== 'Cancelled') {
        const diff = daysBetween(today, p.deadline);
        if (diff !== null && diff >= 0 && diff <= 7) {
          const id = `proj_due:${p.id}:${p.deadline}`;
          alerts.push({
            id,
            category: 'Upcoming Deadline',
            severity: diff <= 2 ? 'warning' : 'info',
            title: `${p.name} deadline in ${diff === 0 ? 'today' : `${diff}d`}`,
            message: `Target deadline ${p.deadline} · ${p.progress}% complete.`,
            projectId: p.id,
            projectName: p.name,
            targetTab: 'timeline',
            date: p.deadline,
            acknowledged: acknowledgedSet.has(id),
          });
        }
      }

      // 4. Tasks: overdue & upcoming
      for (const t of p.tasks || []) {
        if (t.status === 'Completed') continue;
        if (t.dueDate) {
          const diff = daysBetween(today, t.dueDate);
          if (diff !== null && diff < 0) {
            const id = `task_overdue:${p.id}:${t.id}`;
            alerts.push({
              id,
              category: 'Overdue Task',
              severity: 'critical',
              title: `Overdue task: ${t.title}`,
              message: `${p.name} · Due ${t.dueDate} (${Math.abs(diff)}d late) · Assigned to ${t.assignee}.`,
              projectId: p.id,
              projectName: p.name,
              targetTab: 'tasks',
              targetItemId: t.id,
              date: t.dueDate,
              acknowledged: acknowledgedSet.has(id),
            });
          } else if (diff !== null && diff >= 0 && diff <= 5) {
            const id = `task_due:${p.id}:${t.id}:${t.dueDate}`;
            alerts.push({
              id,
              category: 'Upcoming Deadline',
              severity: 'warning',
              title: `Task due ${diff === 0 ? 'today' : `in ${diff}d`}: ${t.title}`,
              message: `${p.name} · Due ${t.dueDate} · ${t.assignee}.`,
              projectId: p.id,
              projectName: p.name,
              targetTab: 'tasks',
              targetItemId: t.id,
              date: t.dueDate,
              acknowledged: acknowledgedSet.has(id),
            });
          }
        }
      }

      // 5. Milestones: completed recently (14d) & upcoming (7d)
      for (const m of p.milestones || []) {
        if (m.status === 'Completed' && m.completionDate) {
          const diff = daysBetween(m.completionDate, today);
          if (diff !== null && diff >= 0 && diff <= 14) {
            const id = `ms_done:${p.id}:${m.id}`;
            alerts.push({
              id,
              category: 'Completed Milestone',
              severity: 'success',
              title: `Milestone completed: ${m.title}`,
              message: `${p.name} · Completed on ${m.completionDate}.`,
              projectId: p.id,
              projectName: p.name,
              targetTab: 'milestones',
              targetItemId: m.id,
              date: m.completionDate,
              acknowledged: acknowledgedSet.has(id),
            });
          }
        } else if (m.status !== 'Completed' && m.targetDate) {
          const diff = daysBetween(today, m.targetDate);
          if (diff !== null && diff >= 0 && diff <= 7) {
            const id = `ms_due:${p.id}:${m.id}:${m.targetDate}`;
            alerts.push({
              id,
              category: 'Upcoming Deadline',
              severity: 'warning',
              title: `Milestone due ${diff === 0 ? 'today' : `in ${diff}d`}: ${m.title}`,
              message: `${p.name} · Target ${m.targetDate}.`,
              projectId: p.id,
              projectName: p.name,
              targetTab: 'milestones',
              targetItemId: m.id,
              date: m.targetDate,
              acknowledged: acknowledgedSet.has(id),
            });
          }
        }
      }

      // 6. Recently updated projects (last 7 days)
      if (p.updated) {
        const updMs = Date.parse(p.updated);
        if (!Number.isNaN(updMs)) {
          const daysAgo = (now.getTime() - updMs) / 86400000;
          if (daysAgo >= 0 && daysAgo <= 7 && (p.tasks?.length || p.milestones?.length || p.isCustom)) {
            const id = `recent:${p.id}:${p.updated.slice(0, 10)}`;
            alerts.push({
              id,
              category: 'Recently Updated',
              severity: 'info',
              title: `Recently updated: ${p.name}`,
              message: `Status: ${p.status} · Progress: ${p.progress}%.`,
              projectId: p.id,
              projectName: p.name,
              targetTab: 'activity',
              date: p.updated.slice(0, 10),
              acknowledged: acknowledgedSet.has(id),
            });
          }
        }
      }
    }

    const sevRank = { critical: 0, warning: 1, info: 2, success: 3 };
    return alerts.sort((a, b) => (sevRank[a.severity] ?? 9) - (sevRank[b.severity] ?? 9) || String(b.date).localeCompare(String(a.date)));
  }

  function generateMarkdownReport(projects, stats, alerts, now = new Date()) {
    const today = todayStr(now);
    const lines = [
      `# RithHub Project Monitoring Report (${today})`,
      '',
      '## Executive Summary',
      `- **Total Projects:** ${stats.totalProjects} (${stats.activeProjects} active, ${stats.completedProjects} completed, ${stats.onHoldProjects} on hold)`,
      `- **Projects At Risk / Overdue:** ${stats.atRiskProjects} at risk, ${stats.overdueProjects} overdue`,
      `- **Tasks:** ${stats.completedTasks}/${stats.totalTasks} completed (${stats.pendingTasks} pending)`,
      `- **Overall Completion:** ${stats.overallCompletion}%`,
      '',
      '## Active Alerts & Risks',
    ];
    const openAlerts = alerts.filter((a) => !a.acknowledged);
    if (openAlerts.length) {
      for (const a of openAlerts.slice(0, 20)) {
        lines.push(`- **[${a.severity.toUpperCase()}] ${a.title}**: ${a.message}`);
      }
    } else {
      lines.push('- No active unacknowledged alerts.');
    }
    lines.push('', '## Project Portfolio', '| Project | Category | Status | Health | Progress | Deadline | Tasks |', '|---|---|---|---|---|---|---|');
    for (const p of projects) {
      const h = p._health || evaluateProjectHealth(p, now);
      const doneT = (p.tasks || []).filter((t) => t.status === 'Completed').length;
      lines.push(`| ${p.name} | ${p.category} | ${p.status} | ${h.health} | ${p.progress}% | ${p.deadline || '—'} | ${doneT}/${(p.tasks || []).length} |`);
    }
    return lines.join('\n') + '\n';
  }

  function generateProjectsCsv(projects, now = new Date()) {
    const csvEsc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['ID', 'Name', 'Category', 'Owner', 'Priority', 'Status', 'Health', 'Progress%', 'StartDate', 'Deadline', 'TasksTotal', 'TasksDone', 'Milestones', 'LiveURL', 'GitHubURL'].join(',');
    const rows = projects.map((p) => {
      const h = p._health || evaluateProjectHealth(p, now);
      const doneT = (p.tasks || []).filter((t) => t.status === 'Completed').length;
      return [
        p.id, p.name, p.category, p.owner, p.priority, p.status, h.health, p.progress,
        p.startDate || '', p.deadline || '', (p.tasks || []).length, doneT, (p.milestones || []).length,
        p.live || '', p.github || '',
      ].map(csvEsc).join(',');
    });
    return [header, ...rows].join('\n') + '\n';
  }

  RithHub.Monitoring = {
    HEALTH_RULES,
    todayStr,
    daysBetween,
    evaluateProjectHealth,
    computeOverviewStats,
    generateAlerts,
    generateMarkdownReport,
    generateProjectsCsv,
  };
})();
