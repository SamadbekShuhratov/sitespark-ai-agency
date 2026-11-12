// Reports computed live from the database (the same data that is mirrored to the
// Google Sheet ledger) — per employee, agency daily/weekly, chart series, CSV.
import { EMPLOYEES, agentName } from './employees.js';
import { dayKey, isToday, inLastDays, inThisWeek, daysAgoKey, fmtLocal } from './util.js';

const inRange = (ts, range) => range === 'daily' ? isToday(ts) : range === 'weekly' ? inLastDays(ts, 7) : true;

export function employeeKpis(db, id, range = 'daily') {
  const r = (ts) => inRange(ts, range);
  switch (id) {
    case 'pm': return { 'Tasks delegated': db.count('tasks', t => /\(PM\)/.test(t.assignedBy) && r(t.createdAt)), 'Daily reports sent': db.count('emails', e => e.meta?.type === 'daily_report' && e.status === 'sent' && r(e.createdAt)), 'Blocked tasks open': db.count('tasks', t => t.status === 'Blocked') };
    case 'scout': { const l = db.find('leads', x => r(x.createdAt)); return { 'Leads found': l.length, 'With phone/email': l.filter(x => x.phone || x.email).length, 'Avg lead score': l.length ? +(l.reduce((s, x) => s + x.score, 0) / l.length).toFixed(1) : 0 }; }
    case 'designer': return { 'Mock-ups built': db.count('mockups', x => r(x.createdAt)), 'Posts created': db.count('posts', x => r(x.createdAt)), 'Posts published': db.count('posts', x => x.status === 'Published' && r(x.publishedAt)) };
    case 'sales': { const p = db.find('proposals', x => r(x.createdAt)); const acc = db.count('proposals', x => r(x.acceptedAt)); const sent = db.count('proposals', x => (x.sentAt || x.status === 'Ready (manual contact)') && r(x.createdAt)); return { 'Offers prepared': p.length, 'Offers sent': sent, 'Offers accepted': acc, 'Win rate %': sent ? Math.round(100 * acc / sent) : 0 }; }
    case 'contracts': { const s = db.find('contracts', x => r(x.signedAt)); return { 'Contracts signed': s.length, 'Intakes received': db.count('contracts', x => r(x.intakeAt)), 'Signed revenue $': s.reduce((a, c) => a + c.price, 0) }; }
    case 'developer': return { 'Sites built': db.count('tasks', t => t.agentId === 'developer' && t.type === 'build_site' && t.status === 'Completed' && r(t.completedAt)), 'Fixes shipped': db.count('tasks', t => t.agentId === 'developer' && t.type === 'fix_site' && t.status === 'Completed' && r(t.completedAt)) };
    case 'qa': { const q = db.find('qaRuns', x => r(x.createdAt) && x.checks); const checks = q.reduce((s, x) => s + x.checks.length, 0); return { 'QA runs': q.length, 'Checks executed': checks, 'Pass rate %': q.length ? Math.round(100 * q.filter(x => x.criticalFailed === 0).length / q.length) : 0 }; }
    case 'devops': { const t = db.find('tickets', x => r(x.createdAt)); return { 'Sites live': db.count('projects', p => p.status === 'Live'), 'Deployments': db.count('deployments', x => r(x.createdAt)), 'Tickets received': t.length, 'Tickets resolved': t.filter(x => x.status === 'Resolved').length, 'Tickets escalated': t.filter(x => x.status === 'Escalated').length }; }
    default: return {};
  }
}

export function employeeReport(db, range = 'daily') {
  return EMPLOYEES.map(e => {
    const mine = db.find('tasks', t => t.agentId === e.id);
    const done = mine.filter(t => t.status === 'Completed' && inRange(t.completedAt, range));
    const durations = done.map(t => t.durationMin).filter(n => typeof n === 'number');
    const current = mine.find(t => t.status === 'In Progress');
    return {
      id: e.id, name: e.name, title: e.title, color: e.color,
      completed: done.length, pending: mine.filter(t => t.status === 'Queued' || t.status === 'In Progress').length,
      blocked: mine.filter(t => t.status === 'Blocked').length,
      avgCompletionMin: durations.length ? +(durations.reduce((a, b) => a + b, 0) / durations.length).toFixed(2) : 0,
      todayOutput: mine.filter(t => t.status === 'Completed' && isToday(t.completedAt)).length,
      status: current ? 'active' : 'idle', currentTask: current ? { id: current.id, title: current.title } : null,
      kpis: employeeKpis(db, e.id, range)
    };
  });
}

export function agencySummary(db, range = 'daily') {
  const r = (ts) => inRange(ts, range);
  const tasks = db.all('tasks');
  return {
    range, generatedAt: new Date().toISOString(),
    tasks: { created: tasks.filter(t => r(t.createdAt)).length, completed: tasks.filter(t => t.status === 'Completed' && r(t.completedAt)).length,
      inProgress: tasks.filter(t => t.status === 'In Progress').length, queued: tasks.filter(t => t.status === 'Queued').length, blocked: tasks.filter(t => t.status === 'Blocked').length },
    pipeline: {
      leads: db.count('leads', l => r(l.createdAt)), mockups: db.count('mockups', m => r(m.createdAt)), offers: db.count('proposals', p => r(p.createdAt)),
      accepted: db.count('proposals', p => r(p.acceptedAt)), signed: db.count('contracts', c => r(c.signedAt)), built: db.count('projects', p => r(p.builtAt)),
      live: db.count('projects', p => p.status === 'Live' && r(p.liveAt)), liveTotal: db.count('projects', p => p.status === 'Live')
    },
    revenue: { signed: db.find('contracts', c => r(c.signedAt)).reduce((s, c) => s + c.price, 0), mrr: db.find('contracts', c => c.status === 'Signed').reduce((s, c) => s + (c.monthly || 0), 0) },
    posts: { created: db.count('posts', p => r(p.createdAt)), published: db.count('posts', p => p.status === 'Published' && r(p.publishedAt)) },
    support: { received: db.count('tickets', t => r(t.createdAt)), resolved: db.count('tickets', t => t.status === 'Resolved' && r(t.createdAt)), escalated: db.count('tickets', t => t.status === 'Escalated' && r(t.createdAt)) },
    leadsToday: db.find('leads', l => isToday(l.createdAt)).map(l => ({ id: l.id, name: l.name, company: l.name, category: l.categoryLabel, source: l.source, status: l.status, phone: l.phone, city: l.city })),
    postsToday: db.find('posts', p => isToday(p.createdAt) || isToday(p.publishedAt)).map(p => ({ id: p.id, platform: p.platform, title: p.title, status: p.status, at: p.publishedAt || p.createdAt })),
    blockedTasks: tasks.filter(t => t.status === 'Blocked').map(t => ({ id: t.id, title: t.title, agent: agentName(t.agentId), reason: t.blockedReason })),
    employees: employeeReport(db, range)
  };
}

export function series(db, days = 14) {
  const keys = Array.from({ length: days }, (_, i) => daysAgoKey(days - 1 - i));
  const per = (col, field, pred = () => true) => keys.map(k => db.count(col, d => d[field] && dayKey(d[field]) === k && pred(d)));
  return {
    days: keys,
    tasksCompleted: per('tasks', 'completedAt', t => t.status === 'Completed'),
    leads: per('leads', 'createdAt'), offers: per('proposals', 'createdAt'), posts: per('posts', 'createdAt'),
    statusCounts: ['Queued', 'In Progress', 'Blocked', 'Completed'].map(s => db.count('tasks', t => t.status === s)),
    byEmployeeWeek: EMPLOYEES.map(e => ({ id: e.id, name: e.name, color: e.color, completed: db.count('tasks', t => t.agentId === e.id && t.status === 'Completed' && inThisWeek(t.completedAt)) }))
  };
}

const csvCell = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const toCsv = (rows) => rows.map(r => r.map(csvCell).join(',')).join('\n') + '\n';

export function csvExport(db, kind, range = 'weekly') {
  if (kind === 'tasks') return toCsv([['Task ID', 'Timestamp', 'Assigned By', 'Agent Name', 'Title', 'Description', 'Priority', 'Status', 'Deadline', 'Output / Result Link', 'Completion Time', 'Duration (min)', 'Blocked Reason'],
    ...db.all('tasks').map(t => [t.id, fmtLocal(t.createdAt), t.assignedBy, agentName(t.agentId), t.title, t.description, t.priority, t.status, t.deadline, t.outputLink || '', fmtLocal(t.completedAt), t.durationMin, t.blockedReason])]);
  if (kind === 'leads') return toCsv([['Lead ID', 'Found', 'Name', 'Category', 'Phone', 'Email', 'Address', 'City', 'Source', 'Source URL', 'Score', 'Status'],
    ...db.all('leads').map(l => [l.id, fmtLocal(l.createdAt), l.name, l.categoryLabel, l.phone, l.email, l.address, l.city, l.source, l.sourceUrl, l.score, l.status])]);
  if (kind === 'report') {
    const s = agencySummary(db, range);
    const rows = [[`${range} report`, fmtLocal(s.generatedAt)], [], ['Employee', 'Title', 'Completed', 'Pending', 'Blocked', 'Avg completion (min)', 'KPIs']];
    for (const e of s.employees) rows.push([e.name, e.title, e.completed, e.pending, e.blocked, e.avgCompletionMin, Object.entries(e.kpis).map(([k, v]) => `${k}: ${v}`).join('; ')]);
    rows.push([], ['Agency', ''], ...Object.entries({ ...s.tasks, ...s.pipeline, signedRevenue: s.revenue.signed, mrr: s.revenue.mrr, postsCreated: s.posts.created, postsPublished: s.posts.published, ticketsReceived: s.support.received, ticketsResolved: s.support.resolved, ticketsEscalated: s.support.escalated }));
    return toCsv(rows);
  }
  return null;
}
