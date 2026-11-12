// Aziza — Project Manager / Chief of Staff.
//  freeform     : the Boss gives the PM a goal -> she routes it to the right employee(s)
//  daily_report : scannable status email to the Boss (completed / in progress / blocked / KPIs per employee)
//  audit        : checks all 7 employees for stuck, overdue and blocked work
import { EMPLOYEES, byId, resolveAgent, agentName } from '../employees.js';
import { agencySummary } from '../reports.js';
import { esc, fmtLocal, dayKey, isToday, parseDeadline } from '../util.js';

const ROUTES = [
  [/\blead|without (a )?(web)?site|\bfind\b.*\b(in|near)\b|research|prospect|scout/i, 'scout'],
  [/post|linkedin|instagram|telegram|facebook|content|copy|blog|caption|mock-?up|design/i, 'designer'],
  [/offer|pricing|price|proposal|follow.?up|sales|pitch|discount/i, 'sales'],
  [/contract|agreement|sign|onboard|intake|timeline/i, 'contracts'],
  [/build|code|develop|feature|page|frontend|backend|api/i, 'developer'],
  [/test|qa|audit|security|broken|redirect|seo check|log/i, 'qa'],
  [/deploy|domain|host|dns|ssl|support|ticket|client success/i, 'devops']
];

export function routeGoal(text) {
  const named = resolveAgent(String(text).match(/\b(?:to|for)\s+(?:the\s+)?([a-z][a-z \-]{2,30}?)(?::|,|$)/i)?.[1] || '');
  if (named && named.id !== 'pm') return named.id;
  for (const [re, id] of ROUTES) if (re.test(text)) return id;
  return null;
}

export function dailyReportHtml(s, { agencyName, dashboardUrl, sheetUrl }) {
  const row = (cells, th) => `<tr>${cells.map(c => `<${th ? 'th' : 'td'} style="border:1px solid #e5e7eb;padding:6px 8px;text-align:left;font-size:13px">${c}</${th ? 'th' : 'td'}>`).join('')}</tr>`;
  const tile = (label, v, color) => `<td style="padding:10px 14px;background:${color};border-radius:8px;color:#fff;text-align:center"><div style="font-size:22px;font-weight:700">${v}</div><div style="font-size:11px">${label}</div></td>`;
  return `<div style="font-family:system-ui,Arial,sans-serif;max-width:720px;color:#111827">
<h2 style="margin:0">${esc(agencyName)} — Daily status ${dayKey()}</h2><p style="color:#6b7280;margin-top:4px">Prepared by Aziza (PM) at ${fmtLocal(s.generatedAt)}</p>
<table cellspacing="6"><tr>${tile('Completed today', s.tasks.completed, '#16a34a')}${tile('In progress', s.tasks.inProgress, '#2563eb')}${tile('Queued', s.tasks.queued, '#6b7280')}${tile('Blocked', s.tasks.blocked, '#dc2626')}</tr></table>
<h3>Pipeline today</h3><p>Leads ${s.pipeline.leads} → Mock-ups ${s.pipeline.mockups} → Offers ${s.pipeline.offers} → Accepted ${s.pipeline.accepted} → Signed ${s.pipeline.signed} → Built ${s.pipeline.built} → Live ${s.pipeline.live} (total live: ${s.pipeline.liveTotal})<br>
Signed revenue today: $${s.revenue.signed} · MRR from support plans: $${s.revenue.mrr} · Posts: ${s.posts.created} created / ${s.posts.published} published · Tickets: ${s.support.received} received, ${s.support.resolved} resolved, ${s.support.escalated} escalated</p>
<h3>Employees</h3><table style="border-collapse:collapse;width:100%">${row(['Employee', 'Status', 'Done today', 'Pending', 'Blocked', 'Avg min', 'KPIs'], true)}
${s.employees.map(e => row([`<b>${esc(e.name)}</b><br><span style="color:#6b7280">${esc(e.title)}</span>`, e.status === 'active' ? `🟢 ${esc(e.currentTask?.title || '')}` : '⚪ idle', e.completed, e.pending, e.blocked, e.avgCompletionMin, Object.entries(e.kpis).map(([k, v]) => `${esc(k)}: <b>${v}</b>`).join('<br>')])).join('')}</table>
<h3>Blocked (${s.blockedTasks.length})</h3>${s.blockedTasks.length ? `<ul>${s.blockedTasks.map(b => `<li><b>${b.id}</b> ${esc(b.title)} — <i>${esc(b.agent)}</i>: ${esc(b.reason)}</li>`).join('')}</ul>` : '<p>None 🎉</p>'}
<h3>Leads found today (${s.leadsToday.length})</h3>${s.leadsToday.length ? `<table style="border-collapse:collapse;width:100%">${row(['Name', 'Category', 'Phone', 'Source', 'Status'], true)}${s.leadsToday.slice(0, 15).map(l => row([esc(l.name), esc(l.category), esc(l.phone || '—'), esc(l.source), esc(l.status)])).join('')}</table>` : '<p>No new leads today.</p>'}
<p style="margin-top:18px"><a href="${esc(dashboardUrl)}">Open the Boss Command Center</a>${sheetUrl ? ` · <a href="${esc(sheetUrl)}">Ledger (Google Sheet)</a>` : ''}</p></div>`;
}

export const pm = {
  async handle(task, ctx) {
    const { db, config, engine, mailer, llm } = ctx;

    if (task.type === 'daily_report') {
      const s = agencySummary(db, 'daily');
      const html = dailyReportHtml(s, { agencyName: config.agencyName, dashboardUrl: ctx.baseUrl() + '/app', sheetUrl: config.sheetUrl });
      const text = `Daily status ${dayKey()}: completed ${s.tasks.completed}, in progress ${s.tasks.inProgress}, queued ${s.tasks.queued}, blocked ${s.tasks.blocked}. Leads ${s.pipeline.leads}, offers ${s.pipeline.offers}, signed ${s.pipeline.signed}, live ${s.pipeline.liveTotal}.\n` +
        s.employees.map(e => `${e.name}: ${e.completed} done, ${e.pending} pending — ${Object.entries(e.kpis).map(([k, v]) => `${k} ${v}`).join(', ')}`).join('\n');
      db.setMeta('lastDailyReport', dayKey());
      if (!config.bossEmail) return { status: 'Blocked', reason: 'BOSS_EMAIL is not set — report generated but nowhere to send it.', output: text };
      const m = await mailer.send({ to: config.bossEmail, subject: `[${config.agencyName}] Daily status — ${dayKey()} — ${s.tasks.completed} done, ${s.tasks.blocked} blocked`, html, text, kind: 'internal', meta: { type: 'daily_report' } });
      if (m.status !== 'sent') return { status: 'Blocked', reason: `Daily report email ${m.status}: ${m.error || 'configure SHEETS_WEBHOOK_URL (Apps Script) or RESEND_API_KEY'}` };
      return { output: `Daily report emailed to the Boss (${m.route}).\n${text}`, link: '/app#reports' };
    }

    if (task.type === 'audit') {
      const findings = [];
      const now = Date.now();
      for (const t of db.find('tasks', t => t.status === 'In Progress' && now - Date.parse(t.startedAt || t.updatedAt) > config.stuckMinutes * 60000)) findings.push(`${t.id} stuck In Progress > ${config.stuckMinutes} min (${agentName(t.agentId)})`);
      for (const t of db.find('tasks', t => t.deadline && t.status !== 'Completed' && t.deadline < dayKey())) findings.push(`${t.id} overdue (deadline ${t.deadline}) — ${t.title}`);
      for (const t of db.find('tasks', t => t.status === 'Blocked')) findings.push(`${t.id} blocked — ${t.blockedReason}`);
      for (const p of db.find('proposals', p => p.status === 'Ready (manual contact)' && now - Date.parse(p.createdAt) > 2 * 86400000 && !p.acceptedAt)) findings.push(`Proposal ${p.id} waiting > 48h for a phone follow-up`);
      const perAgent = EMPLOYEES.filter(e => e.id !== 'pm').map(e => `${e.name}: ${db.count('tasks', t => t.agentId === e.id && t.status === 'Completed' && isToday(t.completedAt))} done today, ${db.count('tasks', t => t.agentId === e.id && t.status === 'Queued')} queued`).join(' · ');
      return { output: `Audit of 7 employees — ${findings.length} finding(s).\n${findings.join('\n') || 'All clear.'}\n${perAgent}` };
    }

    // Free-form goal from the Boss: decide who does it.
    const text = `${task.title} ${task.description}`;
    let target = routeGoal(text);
    if (!target && llm.enabled()) {
      const pick = await llm.json({ system: 'You route tasks inside a web agency. Reply JSON only.', prompt: `Employees: ${EMPLOYEES.filter(e => e.id !== 'pm').map(e => `${e.id}: ${e.title} — ${e.summary}`).join('\n')}\nTask: ${text}\nReturn {"agentId":"<id>","why":"..."}` });
      if (pick?.agentId && byId(pick.agentId) && pick.agentId !== 'pm') target = pick.agentId;
    }
    if (!target) return { output: `I reviewed "${task.title}". It is a management task, so I handled it myself: noted in the ledger and I will track it in today's audit and daily report.` };
    const sub = engine.assign({ title: task.title, description: task.description, agentId: target, priority: task.priority, deadline: task.deadline || parseDeadline(text), assignedBy: `${byId('pm').name} (PM)`, parentId: task.id, type: target === 'scout' ? 'freeform' : 'freeform' });
    return { output: `Delegated to ${agentName(target)} as ${sub.id}. I will follow it on the board and report it in the daily summary.`, link: `/app#task/${sub.id}` };
  }
};
