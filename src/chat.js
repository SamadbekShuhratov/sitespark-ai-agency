// Boss <-> PM / employee chat. Answers are computed from the live database (the
// same records mirrored to the Google Sheet), never invented. Known questions are
// answered deterministically; anything else goes to the LLM (if configured) with a
// JSON snapshot of the real data and an instruction to use only that data.
import { EMPLOYEES, byId, resolveAgent, agentName } from './employees.js';
import { agencySummary, employeeReport, employeeKpis } from './reports.js';
import { isToday, inThisWeek, parseDeadline, fmtLocal, money } from './util.js';

const fmtTask = (t) => `• ${t.id} — ${t.title} (${byId(t.agentId)?.name}, ${t.priority}${t.deadline ? ', due ' + t.deadline : ''})`;

export function parseAssign(text) {
  const m = text.match(/\b(?:assign|give|create)\s+(?:a\s+)?(?:new\s+)?task\s+(?:to|for)\s+(?:the\s+)?(.+?)\s*[:\-–—]\s*(.+)$/is)
    || text.match(/^\s*(?:ask|tell)\s+(?:the\s+)?(.+?)\s+to\s+(.+)$/is);
  if (!m) return null;
  const agent = resolveAgent(m[1]);
  if (!agent) return { error: `I could not find an employee called "${m[1]}". Team: ${EMPLOYEES.map(e => `${e.name} (${e.title})`).join(', ')}.` };
  let body = m[2].trim();
  const deadline = parseDeadline(body);
  body = body.replace(/,?\s*(due|deadline|by)\s+(tomorrow|today|next week|in \d+ days?|\d{4}-\d{2}-\d{2}|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\.?\s*$/i, '').trim();
  const priority = /\burgent|asap\b/i.test(body) ? 'Urgent' : /\bhigh priority|important\b/i.test(body) ? 'High' : /\blow priority\b/i.test(body) ? 'Low' : 'Medium';
  const title = body.charAt(0).toUpperCase() + body.slice(1, 120);
  return { agent, title: title.replace(/\.$/, ''), description: body, deadline, priority };
}

export function answer(db, text, { thread = 'pm', engine } = {}) {
  const q = String(text || '').trim();
  const l = q.toLowerCase();
  const tasks = db.all('tasks');
  const scopeAgent = thread !== 'pm' ? byId(thread) : null;

  // --- create a task from chat ---
  const asg = parseAssign(q);
  if (asg) {
    if (asg.error) return { text: asg.error };
    const t = engine.assign({ title: asg.title, description: asg.description, agentId: asg.agent.id, priority: asg.priority, deadline: asg.deadline, assignedBy: 'Boss (chat)', type: 'freeform' });
    return { text: `Done — created ${t.id} for ${agentName(asg.agent.id)}:\n“${t.title}”\nPriority ${t.priority}${t.deadline ? `, due ${t.deadline}` : ''}. It is Queued now; ${asg.agent.name} will pick it up and the status will update on the board and in the Google Sheet ledger.`, taskId: t.id };
  }

  // --- employee-scoped thread: "what are you working on?" etc. ---
  if (scopeAgent) {
    const mine = tasks.filter(t => t.agentId === scopeAgent.id);
    const cur = mine.find(t => t.status === 'In Progress');
    const queued = mine.filter(t => t.status === 'Queued'); const blocked = mine.filter(t => t.status === 'Blocked');
    const doneToday = mine.filter(t => t.status === 'Completed' && isToday(t.completedAt));
    const last = mine.filter(t => t.status === 'Completed').sort((a, b) => b.completedAt.localeCompare(a.completedAt))[0];
    if (/block|stuck|problem/.test(l)) return { text: blocked.length ? `I have ${blocked.length} blocked task(s):\n${blocked.map(t => `${fmtTask(t)}\n   Reason: ${t.blockedReason}`).join('\n')}` : 'Nothing blocked on my side.' };
    if (/last|latest|recent|output|result|show/.test(l) && last) return { text: `My latest completed task is ${last.id} “${last.title}” (finished ${fmtLocal(last.completedAt)}):\n\n${(last.output || '').slice(0, 1500)}${last.outputLink ? `\n\nLink: ${last.outputLink}` : ''}` };
    const k = employeeKpis(db, scopeAgent.id, 'daily');
    return { text: `I'm ${scopeAgent.name}, ${scopeAgent.title}.\n${cur ? `Right now I'm working on ${cur.id} “${cur.title}”.` : 'I am idle right now.'}\nToday: ${doneToday.length} task(s) completed, ${queued.length} queued, ${blocked.length} blocked.\nKPIs today — ${Object.entries(k).map(([a, b]) => `${a}: ${b}`).join(', ')}.${queued.length ? `\nNext up:\n${queued.slice(0, 5).map(fmtTask).join('\n')}` : ''}${last ? `\nLast finished: ${last.id} “${last.title}” — ask "show your latest output" to see it.` : ''}` };
  }

  // --- 1. running tasks / projects ---
  if (/(how many|which|what).*(running|in progress|active|ongoing|current)/.test(l) || /currently running/.test(l)) {
    const ip = tasks.filter(t => t.status === 'In Progress'); const qd = tasks.filter(t => t.status === 'Queued');
    const projects = db.find('projects', p => p.status !== 'Live');
    return { text: `${ip.length} task(s) are running (In Progress) and ${qd.length} more are queued.\n${ip.map(fmtTask).join('\n') || '• none in progress right now'}${qd.length ? `\nQueued:\n${qd.slice(0, 8).map(fmtTask).join('\n')}` : ''}\nClient website projects in production: ${projects.length}${projects.length ? ' — ' + projects.map(p => `${p.brief.name} (${p.status})`).join(', ') : ''}. Live sites: ${db.count('projects', p => p.status === 'Live')}.` };
  }

  // --- 2. sales team / leads today ---
  if (/lead|sales team|sales status|status of (the )?sales|outbound|prospect/.test(l)) {
    const today = db.find('leads', x => isToday(x.createdAt));
    const props = db.find('proposals', p => isToday(p.createdAt));
    const s = employeeKpis(db, 'sales', 'daily'); const sc = employeeKpis(db, 'scout', 'daily');
    const salesNow = tasks.filter(t => ['scout', 'sales'].includes(t.agentId) && ['In Progress', 'Queued'].includes(t.status));
    return { text: `Sales team (Bekzod — Lead Scout, Sardor — Sales Strategist):\n• Leads generated today: ${today.length} (${sc['With phone/email']} with phone/email, avg score ${sc['Avg lead score']})\n• Offers prepared today: ${props.length}, sent: ${s['Offers sent']}, accepted: ${s['Offers accepted']}\n• Active sales tasks: ${salesNow.length}${salesNow.length ? '\n' + salesNow.map(fmtTask).join('\n') : ''}\n\n${today.length ? 'Lead details:\n' + today.map(x => `• ${x.id} ${x.name} — ${x.categoryLabel}, ${x.city}${x.phone ? ', ☎ ' + x.phone : ''}${x.email ? ', ✉ ' + x.email : ''} | source: ${x.source} | status: ${x.status}`).join('\n') : 'No leads found today yet — ask me to "assign a new task to the Lead Scout: find 10 cafes in Tashkent without a website".'}` };
  }

  // --- 3. posts today ---
  if (/post|publish|social|linkedin|instagram/.test(l)) {
    const pub = db.find('posts', p => p.status === 'Published' && isToday(p.publishedAt));
    const created = db.find('posts', p => isToday(p.createdAt));
    const byPlat = {}; for (const p of pub) byPlat[p.platform] = (byPlat[p.platform] || 0) + 1;
    const readyByPlat = {}; for (const p of created.filter(p => p.status !== 'Published')) readyByPlat[p.platform] = (readyByPlat[p.platform] || 0) + 1;
    return { text: `${pub.length} post(s) were published today${pub.length ? ' — ' + Object.entries(byPlat).map(([k, v]) => `${k}: ${v}`).join(', ') : ''}.\n${pub.map(p => `• [${p.platform}] ${p.title} — ${fmtLocal(p.publishedAt)}`).join('\n')}\n${created.length} post(s) were written today${Object.keys(readyByPlat).length ? `; ${Object.values(readyByPlat).reduce((a, b) => a + b, 0)} are ready but not yet published (${Object.entries(readyByPlat).map(([k, v]) => `${k}: ${v}`).join(', ')})` : ''}.` };
  }

  // --- 4. blocked tasks ---
  if (/block|stuck|why.*(fail|not)/.test(l)) {
    const b = tasks.filter(t => t.status === 'Blocked');
    return { text: b.length ? `${b.length} task(s) are blocked:\n${b.map(t => `${fmtTask(t)}\n   Why: ${t.blockedReason}`).join('\n')}\nYou can press “Retry” on a task after the cause is fixed.` : 'No tasks are blocked right now.' };
  }

  // --- 5. most completed this week ---
  if (/(most|top|best).*(task|complet|productive)|who.*(complet|did).*most|most tasks/.test(l)) {
    const counts = EMPLOYEES.map(e => ({ e, n: tasks.filter(t => t.agentId === e.id && t.status === 'Completed' && inThisWeek(t.completedAt)).length })).sort((a, b) => b.n - a.n);
    if (!counts[0].n) return { text: 'No tasks have been completed this week yet.' };
    const ties = counts.filter(c => c.n === counts[0].n);
    return { text: `${ties.map(c => `${c.e.name} (${c.e.title})`).join(' and ')} completed the most tasks this week: ${counts[0].n}.\nFull ranking (since Monday):\n${counts.map((c, i) => `${i + 1}. ${c.e.name} — ${c.n}`).join('\n')}` };
  }

  // --- extra useful intents ---
  if (/revenue|money|signed|contract|mrr|income/.test(l)) {
    const c = db.all('contracts'); const signed = c.filter(x => x.status === 'Signed');
    return { text: `Contracts: ${c.length} total, ${signed.length} signed (${money(signed.reduce((s, x) => s + x.price, 0))} one-time + ${money(signed.reduce((s, x) => s + (x.monthly || 0), 0))}/month support), ${c.filter(x => x.status === 'Awaiting signature').length} awaiting signature.` };
  }
  if (/live site|website.*live|launched|deployed|client sites?/.test(l)) {
    const live = db.find('projects', p => p.status === 'Live');
    return { text: `${live.length} client site(s) live:\n${live.map(p => `• ${p.brief.name} — ${p.liveUrl}`).join('\n') || '• none yet'}\nIn production: ${db.count('projects', p => p.status !== 'Live')}.` };
  }
  if (/ticket|support/.test(l)) {
    const t = db.all('tickets');
    return { text: `Support desk: ${t.length} tickets received, ${t.filter(x => x.status === 'Resolved').length} resolved, ${t.filter(x => x.status === 'Escalated').length} escalated, ${t.filter(x => x.status === 'Open').length} open.` };
  }
  const who = resolveAgent(l.replace(/status|what is|doing|working on|of|the/g, ' '));
  if (who && /(status|doing|working|what.*(is|has)|how is)/.test(l)) {
    const r = employeeReport(db, 'daily').find(x => x.id === who.id);
    return { text: `${r.name} (${r.title}) is ${r.status}${r.currentTask ? ` on ${r.currentTask.id} “${r.currentTask.title}”` : ''}. Today: ${r.completed} completed, ${r.pending} pending, ${r.blocked} blocked, avg ${r.avgCompletionMin} min/task. KPIs: ${Object.entries(r.kpis).map(([a, b]) => `${a} ${b}`).join(', ')}.` };
  }
  if (/summary|overview|today|report|how are we|status/.test(l)) {
    const s = agencySummary(db, 'daily');
    return { text: `Today so far: ${s.tasks.completed} tasks completed, ${s.tasks.inProgress} in progress, ${s.tasks.queued} queued, ${s.tasks.blocked} blocked.\nPipeline: ${s.pipeline.leads} leads → ${s.pipeline.mockups} demos → ${s.pipeline.offers} offers → ${s.pipeline.accepted} accepted → ${s.pipeline.signed} signed → ${s.pipeline.liveTotal} live in total.\nPosts: ${s.posts.created} written, ${s.posts.published} published. Tickets: ${s.support.received} received.` };
  }
  return null; // unknown -> LLM fallback (handled by caller)
}

export async function chat(ctx, thread, text) {
  const { db, llm, engine } = ctx;
  db.insert('chats', { thread, role: 'boss', text: String(text).slice(0, 4000) });
  let res = answer(db, text, { thread, engine });
  if (!res && llm.enabled()) {
    const s = agencySummary(db, 'weekly');
    const recent = db.all('tasks').slice(-60).map(t => ({ id: t.id, agent: byId(t.agentId)?.name, title: t.title, status: t.status, priority: t.priority, created: t.createdAt, completed: t.completedAt, blockedReason: t.blockedReason || undefined }));
    const who = thread === 'pm' ? 'Aziza, the Project Manager' : `${byId(thread).name}, the ${byId(thread).title}`;
    const reply = await llm.complete({ system: `You are ${who} at ${ctx.config.agencyName}. Answer the Boss briefly and ONLY from the JSON data provided. If the data does not contain the answer, say so plainly. Never invent numbers, names or tasks.`,
      prompt: `DATA (live database):\n${JSON.stringify({ weekly: s, recentTasks: recent })}\n\nBOSS: ${text}` });
    if (reply) res = { text: reply, llm: true };
  }
  if (!res) res = { text: `I answer from the live ledger. Try:\n• How many tasks are currently running?\n• What is the status of the sales team? How many leads were generated today?\n• How many posts were published today, and on which platforms?\n• Which tasks are blocked, and why?\n• Which employee completed the most tasks this week?\n• Assign a new task to the Content Writer: write 3 LinkedIn posts about our new service, due tomorrow.` };
  const msg = db.insert('chats', { thread, role: thread === 'pm' ? 'pm' : 'agent', agentId: thread, text: res.text, taskId: res.taskId, llm: !!res.llm });
  return msg;
}
