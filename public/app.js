// Boss Command Center — vanilla JS single-page app (no build step, CSP-safe: no inline handlers).
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const linkify = (s) => esc(s).replace(/(https?:\/\/[^\s<]+|\/app#[\w/-]+)/g, (u) => `<a href="${u}" ${u.startsWith('http') ? 'target="_blank" rel="noopener"' : ''}>${u}</a>`);
  const fmt = (d) => d ? new Date(d).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—';
  const main = $('#main');
  const STATUS_CLASS = { Queued: 'q', 'In Progress': 'ip', Blocked: 'bl', Completed: 'ok' };
  let S = null; let view = 'overview'; let chatThread = 'pm'; let boardMode = 'kanban';
  const filters = { agent: '', status: '', priority: '', from: '', to: '', q: '' };

  async function api(path, opt = {}) {
    const r = await fetch(path, { ...opt, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', ...(opt.headers || {}) }, body: opt.body && typeof opt.body !== 'string' ? JSON.stringify(opt.body) : opt.body });
    if (r.status === 401) { location.href = '/login'; throw new Error('signed out'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
    return j;
  }
  function toast(text, kind = '') { const t = document.createElement('div'); t.className = `toast ${kind}`; t.textContent = text; $('#toasts').append(t); setTimeout(() => t.remove(), 4500); }
  const pill = (s) => `<span class="pill ${STATUS_CLASS[s] || ''}">${esc(s)}</span>`;
  const prio = (p) => `<span class="prio ${String(p).toLowerCase()}">${esc(p)}</span>`;
  const emp = (id) => S.employees.find(e => e.id === id) || { name: id, title: '', color: '#999' };
  const avatar = (id, size = '') => { const e = emp(id); return `<span class="av ${size}" style="background:${e.color}" title="${esc(e.name)}">${esc(e.name[0])}</span>`; };

  async function loadState() { S = await api('/api/state'); const b = $('#apprBadge'); b.hidden = !S.pendingApprovals; b.textContent = S.pendingApprovals; }

  // ------------------------------------------------------------- views
  const views = {
    async overview() {
      const integ = S.integrations;
      main.innerHTML = `<header class="ph"><div><h1>Employee overview</h1><p class="muted">${esc(S.agency)} · ${S.today} (${esc(S.timezone)}) · 1 Project Manager + 7 specialists</p></div>
<div class="row"><button class="btn primary" data-act="hunt-open">🔎 Find new leads</button><button class="btn" data-act="daily-now">✉️ Send daily report now</button></div></header>
${(!integ.ledger.enabled || !integ.email || !integ.bossEmail) ? `<div class="warn">⚠️ Setup: ${!integ.ledger.enabled ? 'Google Sheet ledger not connected (SHEETS_WEBHOOK_URL). ' : ''}${!integ.email ? 'No email route. ' : ''}${!integ.bossEmail ? 'BOSS_EMAIL not set. ' : ''}See README → “Google Sheet &amp; email”.</div>` : ''}
<div class="cards">${S.employees.map(e => `<article class="ecard" data-act="chat-with" data-id="${e.id}">
<div class="ehead">${avatar(e.id, 'lg')}<div><h3>${esc(e.name)}</h3><p>${esc(e.title)}</p></div><span class="state ${e.status}">${e.status === 'active' ? '● active' : '○ idle'}</span></div>
<p class="cur">${e.currentTask ? `Working on <a href="#task/${e.currentTask.id}">${e.currentTask.id}</a> ${esc(e.currentTask.title)}` : '<span class="muted">No task in progress</span>'}</p>
<div class="estats"><div><b>${e.todayOutput}</b><small>output today</small></div><div><b>${e.pending}</b><small>pending</small></div><div><b>${e.blocked}</b><small>blocked</small></div></div>
<ul class="kpis">${Object.entries(e.kpisToday).map(([k, v]) => `<li><span>${esc(k)}</span><b>${v}</b></li>`).join('')}</ul>
<p class="kit">ai-employees kit: <code>${esc(e.kit)}</code></p></article>`).join('')}</div>`;
    },

    async assign() {
      main.innerHTML = `<header class="ph"><div><h1>Assign a task</h1><p class="muted">Give it to the Project Manager (she routes it) or directly to one employee. It is written to the Google Sheet ledger instantly.</p></div></header>
<form id="assignForm" class="panel form-grid">
<label class="span2">Title<input name="title" required maxlength="200" placeholder="e.g. Find 10 cafés in Samarkand without a website"></label>
<label class="span2">Description<textarea name="description" rows="4" maxlength="4000" placeholder="Details, links, expected output…"></textarea></label>
<label>Assign to<select name="agentId">${S.employees.map(e => `<option value="${e.id}">${esc(e.name)} — ${esc(e.title)}</option>`).join('')}</select></label>
<label>Priority<select name="priority">${S.priorities.map(p => `<option ${p === 'Medium' ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
<label>Deadline<input name="deadline" type="date"></label>
<div class="span2"><button class="btn primary">Assign task</button></div></form>
<div class="panel"><h3>What each employee does</h3><ul class="who">${S.employees.map(e => `<li>${avatar(e.id)} <b>${esc(e.name)}</b> — ${esc(e.summary)}</li>`).join('')}</ul></div>`;
      $('#assignForm').addEventListener('submit', async (ev) => {
        ev.preventDefault(); const f = Object.fromEntries(new FormData(ev.target));
        try { const t = await api('/api/tasks', { method: 'POST', body: f }); toast(`${t.id} assigned to ${emp(t.agentId).name}`, 'ok'); location.hash = `#task/${t.id}`; } catch (e) { toast(e.message, 'err'); }
      });
    },

    async board() {
      const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
      const tasks = await api('/api/tasks' + (qs ? '?' + qs : ''));
      const sel = (name, opts, label) => `<select data-filter="${name}"><option value="">${label}</option>${opts.map(([v, t]) => `<option value="${esc(v)}" ${filters[name] === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
      const card = (t) => `<a class="tcard" href="#task/${t.id}"><div class="trow">${avatar(t.agentId, 'sm')}<b>${t.id}</b>${prio(t.priority)}</div><p>${esc(t.title)}</p>
<small class="muted">${esc(emp(t.agentId).name)} · ${fmt(t.createdAt)}${t.deadline ? ' · due ' + t.deadline : ''}</small>${t.status === 'Blocked' ? `<small class="reason">⛔ ${esc((t.blockedReason || '').slice(0, 120))}</small>` : ''}</a>`;
      main.innerHTML = `<header class="ph"><div><h1>Live task board</h1><p class="muted">${tasks.length} task(s) · updates live as employees work</p></div>
<div class="row"><button class="btn ${boardMode === 'kanban' ? 'primary' : ''}" data-act="mode" data-m="kanban">Board</button><button class="btn ${boardMode === 'table' ? 'primary' : ''}" data-act="mode" data-m="table">Table</button><a class="btn" href="/api/export/tasks.csv">⬇ CSV</a></div></header>
<div class="filters">${sel('agent', S.employees.map(e => [e.id, e.name + ' — ' + e.title]), 'All employees')}${sel('status', S.statuses.map(s => [s, s]), 'All statuses')}${sel('priority', S.priorities.map(p => [p, p]), 'All priorities')}
<label>From <input type="date" data-filter="from" value="${filters.from}"></label><label>To <input type="date" data-filter="to" value="${filters.to}"></label><input type="search" placeholder="Search…" data-filter="q" value="${esc(filters.q)}"><button class="btn ghost sm" data-act="clear-filters">Clear</button></div>
${boardMode === 'kanban' ? `<div class="kanban">${S.statuses.map(s => { const col = tasks.filter(t => t.status === s); return `<section class="col ${STATUS_CLASS[s]}"><h3>${s} <span>${col.length}</span></h3>${col.map(card).join('') || '<p class="muted empty">—</p>'}</section>`; }).join('')}</div>`
  : `<div class="panel"><table class="tbl"><thead><tr><th>ID</th><th>Title</th><th>Employee</th><th>Priority</th><th>Status</th><th>Assigned by</th><th>Created</th><th>Deadline</th><th>Completed</th></tr></thead><tbody>${tasks.map(t => `<tr class="click" data-act="open-task" data-id="${t.id}"><td>${t.id}</td><td>${esc(t.title)}</td><td>${avatar(t.agentId, 'sm')} ${esc(emp(t.agentId).name)}</td><td>${prio(t.priority)}</td><td>${pill(t.status)}</td><td>${esc(t.assignedBy)}</td><td>${fmt(t.createdAt)}</td><td>${t.deadline || '—'}</td><td>${fmt(t.completedAt)}</td></tr>`).join('')}</tbody></table></div>`}`;
    },

    async reports() {
      const range = view.endsWith('weekly') ? 'weekly' : 'daily';
      const { summary: s, series: ser } = await api('/api/reports?range=' + range);
      const tile = (l, v, c = '') => `<div class="tile ${c}"><b>${v}</b><span>${esc(l)}</span></div>`;
      main.innerHTML = `<header class="ph"><div><h1>Reports</h1><p class="muted">Computed live from the ledger · ${range === 'weekly' ? 'last 7 days' : 'today'}</p></div>
<div class="row"><a class="btn ${range === 'daily' ? 'primary' : ''}" href="#reports">Daily</a><a class="btn ${range === 'weekly' ? 'primary' : ''}" href="#reports-weekly">Weekly</a>
<a class="btn" href="/api/export/report.csv?range=${range}">⬇ Report CSV</a><a class="btn" href="/api/export/leads.csv">⬇ Leads CSV</a><a class="btn" href="/reports/print?range=${range}" target="_blank">🖨 PDF</a></div></header>
<div class="tiles">${tile('Tasks completed', s.tasks.completed, 'ok')}${tile('In progress', s.tasks.inProgress, 'ip')}${tile('Queued', s.tasks.queued)}${tile('Blocked', s.tasks.blocked, 'bl')}${tile('Leads', s.pipeline.leads)}${tile('Offers', s.pipeline.offers)}${tile('Signed', s.pipeline.signed)}${tile('Sites live (total)', s.pipeline.liveTotal, 'ok')}${tile('Signed revenue', '$' + s.revenue.signed)}${tile('MRR', '$' + s.revenue.mrr)}${tile('Posts published', s.posts.published)}${tile('Tickets resolved', `${s.support.resolved}/${s.support.received}`)}</div>
<div class="charts">${Charts.lines({ title: 'Last 14 days', labels: ser.days, series: [{ name: 'Tasks completed', color: '#6d5efc', values: ser.tasksCompleted }, { name: 'Leads', color: '#0ea5e9', values: ser.leads }, { name: 'Offers', color: '#f59e0b', values: ser.offers }, { name: 'Posts', color: '#ec4899', values: ser.posts }] })}
${Charts.donut({ title: 'All tasks by status', labels: ['Queued', 'In Progress', 'Blocked', 'Completed'], values: ser.statusCounts, colors: ['#94a3b8', '#3b82f6', '#ef4444', '#22c55e'] })}
${Charts.bars({ title: 'Tasks completed this week by employee', labels: ser.byEmployeeWeek.map(e => e.name), values: ser.byEmployeeWeek.map(e => e.completed), color: ser.byEmployeeWeek.map(e => e.color) })}
${Charts.bars({ title: `Client pipeline (${range})`, labels: ['Leads', 'Demos', 'Offers', 'Accepted', 'Signed', 'Built', 'Live'], values: [s.pipeline.leads, s.pipeline.mockups, s.pipeline.offers, s.pipeline.accepted, s.pipeline.signed, s.pipeline.built, s.pipeline.live], color: '#10b981' })}</div>
<div class="panel"><h3>Per-employee report</h3><table class="tbl"><thead><tr><th>Employee</th><th>Completed</th><th>Pending</th><th>Blocked</th><th>Avg completion</th><th>KPIs</th></tr></thead><tbody>
${s.employees.map(e => `<tr><td>${avatar(e.id, 'sm')} <b>${esc(e.name)}</b><br><small class="muted">${esc(e.title)}</small></td><td>${e.completed}</td><td>${e.pending}</td><td>${e.blocked}</td><td>${e.avgCompletionMin} min</td><td class="kpicell">${Object.entries(e.kpis).map(([k, v]) => `<span>${esc(k)}: <b>${v}</b></span>`).join('')}</td></tr>`).join('')}</tbody></table></div>
<div class="grid2"><div class="panel"><h3>Sales / outbound — leads today (${s.leadsToday.length})</h3><table class="tbl"><thead><tr><th>Name</th><th>Category</th><th>Phone</th><th>Source</th><th>Status</th></tr></thead><tbody>${s.leadsToday.map(l => `<tr><td>${esc(l.name)}</td><td>${esc(l.category)}</td><td>${esc(l.phone || '—')}</td><td>${esc(l.source)}</td><td>${esc(l.status)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No leads today</td></tr>'}</tbody></table></div>
<div class="panel"><h3>Content — posts today (${s.postsToday.length})</h3><table class="tbl"><thead><tr><th>Platform</th><th>Title</th><th>Status</th><th>Time</th></tr></thead><tbody>${s.postsToday.map(p => `<tr><td>${esc(p.platform)}</td><td>${esc(p.title)}</td><td>${esc(p.status)}</td><td>${fmt(p.at)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No posts today</td></tr>'}</tbody></table>
<h3>Support</h3><p>Tickets received <b>${s.support.received}</b> · resolved <b>${s.support.resolved}</b> · escalated <b>${s.support.escalated}</b></p></div></div>
${s.blockedTasks.length ? `<div class="panel"><h3>Blocked</h3>${s.blockedTasks.map(b => `<p><a href="#task/${b.id}">${b.id}</a> ${esc(b.title)} — <i>${esc(b.agent)}</i><br><span class="reason">${esc(b.reason)}</span></p>`).join('')}</div>` : ''}`;
    },

    async chat() {
      const msgs = await api('/api/chat/' + chatThread);
      const e = emp(chatThread);
      const samples = chatThread === 'pm' ? ['How many projects/tasks are currently running?', 'What is the status of the sales team? How many leads were generated today? Give me the details.', 'How many posts were published today, and on which platforms?', 'Which tasks are blocked, and why?', 'Which employee completed the most tasks this week?', 'Assign a new task to the Content Writer: write 3 LinkedIn posts about our new service, due tomorrow.']
        : ['What are you working on?', 'Show your latest output', 'Anything blocked?'];
      main.innerHTML = `<header class="ph"><div><h1>Chat</h1><p class="muted">Answers come from the live ledger. History is saved.</p></div></header>
<div class="chat"><aside class="threads">${S.employees.map(x => `<button class="thread ${x.id === chatThread ? 'on' : ''}" data-act="thread" data-id="${x.id}">${avatar(x.id, 'sm')}<span><b>${esc(x.name)}</b><small>${esc(x.title)}</small></span></button>`).join('')}</aside>
<section class="convo"><div class="chead">${avatar(e.id)} <b>${esc(e.name)}</b> <span class="muted">${esc(e.title)}</span></div><div id="msgs" class="msgs">${msgs.map(m => `<div class="msg ${m.role === 'boss' ? 'me' : ''}"><div class="bubble">${linkify(m.text).replace(/\n/g, '<br>')}${m.taskId ? `<br><a href="#task/${m.taskId}">Open ${m.taskId} →</a>` : ''}</div><small>${m.role === 'boss' ? 'You' : esc(e.name)}${m.llm ? ' · AI' : ''} · ${fmt(m.createdAt)}</small></div>`).join('') || `<p class="muted empty">Say hello to ${esc(e.name)}.</p>`}</div>
<div class="samples">${samples.map(q => `<button class="chip" data-act="sample" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
<form id="chatForm" class="cform"><input id="chatInput" autocomplete="off" placeholder="Message ${esc(e.name)}…" maxlength="2000"><button class="btn primary">Send</button></form></section></div>`;
      const box = $('#msgs'); box.scrollTop = box.scrollHeight;
      $('#chatForm').addEventListener('submit', async (ev) => { ev.preventDefault(); const i = $('#chatInput'); const text = i.value.trim(); if (!text) return; i.value = ''; i.disabled = true; try { await api('/api/chat/' + chatThread, { method: 'POST', body: { text } }); await render(); } catch (e) { toast(e.message, 'err'); } finally { const n = $('#chatInput'); if (n) { n.disabled = false; n.focus(); } } });
    },

    async leads() {
      const leads = await api('/api/leads');
      main.innerHTML = `<header class="ph"><div><h1>Leads — businesses without a website</h1><p class="muted">${leads.length} total · real data from OpenStreetMap</p></div><div class="row"><button class="btn primary" data-act="hunt-open">🔎 Find new leads</button><a class="btn" href="/api/export/leads.csv">⬇ CSV</a></div></header>
<div class="panel"><table class="tbl"><thead><tr><th>ID</th><th>Business</th><th>Category</th><th>Contact</th><th>Address</th><th>Score</th><th>Status</th><th></th></tr></thead><tbody>
${leads.map(l => `<tr><td>${l.id}</td><td><b>${esc(l.name)}</b><br><a href="${esc(l.sourceUrl)}" target="_blank" rel="noopener" class="muted">${esc(l.source)} ↗</a></td><td>${esc(l.categoryLabel)}</td><td>${esc(l.phone || '')}${l.email ? '<br>' + esc(l.email) : ''}${l.socials?.instagram ? '<br>IG ' + esc(l.socials.instagram) : ''}</td><td>${esc(l.address || l.city)}</td><td>${l.score}</td><td>${esc(l.status)}${l.demoViews ? `<br><small>${l.demoViews} demo view(s)</small>` : ''}</td>
<td>${l.mockupId ? '' : `<button class="btn sm" data-act="mockup" data-id="${l.id}">Make demo</button>`}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">No leads yet — click “Find new leads”.</td></tr>'}</tbody></table></div>`;
    },

    async pipeline() {
      const d = await api('/api/pipeline'); const posts = await api('/api/posts');
      main.innerHTML = `<header class="ph"><div><h1>Clients &amp; sites</h1><p class="muted">Demo → offer → agreement → build → QA → launch → support</p></div></header>
<div class="panel"><h3>Projects (${d.projects.length})</h3><table class="tbl"><thead><tr><th>ID</th><th>Client</th><th>Package</th><th>Status</th><th>Due</th><th>Preview / Live</th><th>QA</th></tr></thead><tbody>${d.projects.map(p => `<tr><td>${p.id}</td><td>${esc(p.brief.name)}</td><td>${esc(p.packageId)}${p.planId ? ' + ' + esc(p.planId) : ''}</td><td>${pill(p.status === 'Live' ? 'Completed' : 'In Progress').replace(/>[^<]+</, '>' + esc(p.status) + '<')}</td><td>${p.due}</td><td>${p.previewUrl ? `<a href="${esc(p.previewUrl)}" target="_blank" rel="noopener">preview</a>` : ''}${p.liveUrl ? ` · <a href="${esc(p.liveUrl)}" target="_blank" rel="noopener">live ↗</a>` : ''}</td><td>${p.qaPreview ? `<a href="#qa/${p.qaPreview}">preview</a>` : ''}${p.qaProduction ? ` · <a href="#qa/${p.qaProduction}">prod</a>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No projects yet</td></tr>'}</tbody></table></div>
<div class="panel"><h3>Proposals (${d.proposals.length})</h3><table class="tbl"><thead><tr><th>ID</th><th>Business</th><th>Status</th><th>Channel</th><th>Views</th><th>Accepted</th><th>Link</th></tr></thead><tbody>${d.proposals.map(p => `<tr><td>${p.id}</td><td>${esc(p.lead)}</td><td>${esc(p.status)}</td><td>${esc(p.channel || '')}</td><td>${p.views || 0}</td><td>${p.acceptedAt ? `${esc(p.acceptedPackage)}${p.acceptedPlan ? ' + ' + esc(p.acceptedPlan) : ''} by ${esc(p.acceptedBy)}` : '—'}</td><td><a href="/p/${p.token}" target="_blank" rel="noopener">open ↗</a></td></tr>`).join('') || '<tr><td colspan="7" class="muted">No proposals yet</td></tr>'}</tbody></table></div>
<div class="grid2"><div class="panel"><h3>Agreements (${d.contracts.length})</h3><table class="tbl"><tbody>${d.contracts.map(c => `<tr><td>${c.id}</td><td>${esc(c.lead)}</td><td>$${c.price}${c.monthly ? ` + $${c.monthly}/mo` : ''}</td><td>${esc(c.status)}${c.signedName ? ` — ${esc(c.signedName)}` : ''}</td><td>${c.intake ? 'intake ✓' : 'intake —'}</td><td><a href="/c/${c.token}" target="_blank" rel="noopener">open</a></td></tr>`).join('') || '<tr><td class="muted">None</td></tr>'}</tbody></table></div>
<div class="panel"><h3>Support tickets (${d.tickets.length})</h3><table class="tbl"><tbody>${d.tickets.map(t => `<tr><td>${t.id}</td><td>${esc(t.subject)}</td><td>${esc(t.category || '')}</td><td>${esc(t.status)}</td></tr>`).join('') || '<tr><td class="muted">None</td></tr>'}</tbody></table></div></div>
<div class="panel"><h3>Demo mock-ups (${d.mockups.length})</h3><div class="chips">${d.mockups.map(m => `<a class="chip" href="/demo/${m.slug}" target="_blank" rel="noopener">${esc(m.lead)} ↗</a>`).join('') || '<span class="muted">None</span>'}</div></div>
<div class="panel"><h3>Agency social posts (${posts.length})</h3><table class="tbl"><thead><tr><th>ID</th><th>Platform</th><th>Title</th><th>Status</th><th>Created</th><th></th></tr></thead><tbody>${posts.map(p => `<tr><td>${p.id}</td><td>${esc(p.platform)}</td><td title="${esc(p.body)}">${esc(p.title)}</td><td>${esc(p.status)}</td><td>${fmt(p.createdAt)}</td><td>${p.status !== 'Published' ? `<button class="btn sm" data-act="copy-post" data-id="${p.id}">Copy</button> <button class="btn sm" data-act="publish" data-id="${p.id}">Mark published</button>` : fmt(p.publishedAt)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No posts yet</td></tr>'}</tbody></table></div>`;
      main._posts = posts;
    },

    async approvals() {
      const list = await api('/api/approvals');
      main.innerHTML = `<header class="ph"><div><h1>Approvals</h1><p class="muted">Guardrail: outbound messages and spending wait for you (ai-employees LAW 2). Release channels with RELEASE_* env vars.</p></div></header>
<div class="panel">${list.map(a => `<div class="appr ${a.status.toLowerCase()}"><div><b>${a.id} · ${esc(a.title)}</b><p>${esc(a.detail || '')}</p><small class="muted">requested by ${esc(emp(a.requestedBy).name)} · ${fmt(a.createdAt)} · ${esc(a.status)}${a.result ? ' → ' + esc(a.result) : ''}${a.error ? ' (' + esc(a.error) + ')' : ''}</small></div>
${a.status === 'Pending' ? `<div class="row"><button class="btn primary sm" data-act="approve" data-id="${a.id}">Approve</button><button class="btn sm" data-act="reject" data-id="${a.id}">Reject</button></div>` : ''}</div>`).join('') || '<p class="muted">Nothing waiting for you.</p>'}</div>`;
    },

    async testlab() {
      const d = await api('/api/testlab');
      const STEP = [['received', 'Request'], ['demo', 'Demo'], ['offer', 'Offer'], ['accepted', 'Accepted'], ['signed', 'Signed'], ['building', 'Build+QA'], ['live', 'Live']];
      const L = (href, label) => href ? `<a href="${esc(href)}" target="_blank" rel="noopener">${label} ↗</a>` : `<span class="muted">${label}</span>`;
      main.innerHTML = `<header class="ph"><div><h1>Test Lab</h1><p class="muted">Test every employee and the customer side yourself. Everything here creates real records in the ledger.</p></div>
<div class="row"><a class="btn primary" href="/" target="_blank" rel="noopener">🌐 Open agency website (customer side)</a><button class="btn" data-act="samples">▶ Run a sample task for all 8 employees</button></div></header>
<div class="grid2"><div class="panel"><h3>How to test the full customer journey</h3><ol class="guide">
<li>Open the <b>agency website</b> and submit “Get a free demo” as a business owner (use your own email to receive the offer).</li>
<li>You land on the <b>status page</b>. Malika designs the demo, Sardor prepares the offer. The page refreshes by itself.</li>
<li>Open the <b>offer</b>, choose a package + care plan and accept. Nilufar prepares the <b>agreement</b>. Sign it and fill in the <b>onboarding form</b>.</li>
<li>Timur builds the site, Kamola runs 30+ QA &amp; security tests, Rustam deploys it and hands it over. Watch it on the <a href="#board">Live task board</a>.</li>
<li>Open the <b>live site</b>, send a message through its contact form. Then open the <b>client inbox</b> with the login below and send a support ticket. Rustam triages it.</li></ol></div>
<form id="leadForm" class="panel form-grid"><h3 class="span2">Add a business manually (skips the lead search)</h3>
<label>Business name<input name="name" required maxlength="80" placeholder="e.g. Test Bakery"></label>
<label>Category<select name="category">${d.categories.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></label>
<label>City<input name="city" value="Tashkent"></label><label>Phone<input name="phone" placeholder="+998…"></label>
<label>Email (offer goes here)<input name="email" type="email"></label><label>Address<input name="address"></label>
<div class="span2"><button class="btn primary">Add &amp; design a demo</button></div></form></div>
<div class="panel"><h3>Customer-side links for every lead (${d.leads.length})</h3><table class="tbl"><thead><tr><th>Lead</th><th>Progress</th><th>Customer pages</th><th>Site</th><th>Client inbox login</th><th>QA</th></tr></thead><tbody>
${d.leads.map(l => `<tr><td><b>${esc(l.name)}</b><br><small class="muted">${l.id} · ${esc(l.source)}</small></td>
<td><div class="dots">${STEP.map(([k, t]) => `<i class="${l.done[k] ? 'on' : k === l.current ? 'now' : ''}" title="${t}"></i>`).join('')}</div><small>${esc(l.status)}</small></td>
<td class="links">${L(l.links.status, 'Status page')} ${L(l.links.demo, 'Demo')} ${L(l.links.offer, 'Offer')} ${L(l.links.contract, l.done.signed ? 'Intake form' : 'Agreement')}</td>
<td class="links">${L(l.links.preview, 'Preview')} ${L(l.links.live, 'Live')}</td>
<td>${l.inboxLogin ? `${L(l.links.inbox, 'Inbox')}<br><code>${esc(l.inboxLogin.user)}</code> / <code>${esc(l.inboxLogin.password)}</code>` : '<span class="muted">after build</span>'}</td>
<td>${l.qa.preview ? `<a href="#qa/${l.qa.preview}">preview</a>` : ''} ${l.qa.production ? `<a href="#qa/${l.qa.production}">prod</a>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No leads yet — add one above or use the agency website.</td></tr>'}</tbody></table></div>`;
      $('#leadForm').addEventListener('submit', async (ev) => { ev.preventDefault(); try { const l = await api('/api/leads', { method: 'POST', body: Object.fromEntries(new FormData(ev.target)) }); toast(`${l.id} added — Malika is designing the demo`, 'ok'); ev.target.reset(); document.activeElement.blur(); render(); } catch (e) { toast(e.message, 'err'); } });
    },

    async logs() {
      const [logs, emails] = await Promise.all([api('/api/logs'), api('/api/emails')]);
      const i = S.integrations;
      const ok = (b) => b ? '<span class="pill ok">connected</span>' : '<span class="pill bl">not configured</span>';
      main.innerHTML = `<header class="ph"><div><h1>Logs &amp; integrations</h1></div><div class="row"><button class="btn" data-act="resync">↻ Re-sync ledger</button></div></header>
<div class="grid2"><div class="panel"><h3>Integrations</h3><table class="tbl"><tbody>
<tr><td>Google Sheet ledger</td><td>${ok(i.ledger.enabled)} ${i.ledger.sheetUrl ? `<a href="${esc(i.ledger.sheetUrl)}" target="_blank" rel="noopener">open sheet ↗</a>` : ''}<br><small class="muted">synced ${i.ledger.synced} · pending ${i.ledger.pending}${i.ledger.lastOk ? ' · last ok ' + fmt(i.ledger.lastOk) : ''}${i.ledger.lastError ? ' · error: ' + esc(i.ledger.lastError) : ''}</small></td></tr>
<tr><td>Email (Gmail via Apps Script / Resend)</td><td>${ok(i.email)} ${i.bossEmail ? '' : '<small>BOSS_EMAIL missing</small>'}</td></tr>
<tr><td>LLM (Claude API)</td><td>${ok(i.llm)} <small class="muted">optional — templates are used without it</small></td></tr>
<tr><td>Netlify hosting</td><td>${ok(i.netlify)} <small class="muted">optional — agency server hosts sites without it</small></td></tr>
<tr><td>Social publishing webhook</td><td>${ok(i.socialWebhook)}</td></tr>
<tr><td>Releases</td><td>${Object.entries(S.releases).map(([k, v]) => `${k}: <b>${v ? 'released' : 'held'}</b>`).join(' · ')}</td></tr></tbody></table></div>
<div class="panel"><h3>Emails (${emails.length})</h3><table class="tbl"><tbody>${emails.slice(0, 30).map(e => `<tr><td>${fmt(e.createdAt)}</td><td>${esc(e.kind)}</td><td>${esc(e.to || '—')}</td><td>${esc(e.subject)}</td><td>${esc(e.status)}${e.error ? ' — ' + esc(e.error) : ''}</td></tr>`).join('') || '<tr><td class="muted">None</td></tr>'}</tbody></table></div></div>
<div class="panel"><h3>Server log (latest 300)</h3><div class="logbox">${logs.map(l => `<div class="log ${l.level}"><span>${fmt(l.at)}</span><b>${l.level}</b><i>${esc(l.source)}</i>${esc(l.msg)}${l.meta ? ` <code>${esc(JSON.stringify(l.meta)).slice(0, 300)}</code>` : ''}</div>`).join('')}</div></div>`;
    }
  };

  // ------------------------------------------------------------- modals
  async function openTask(id) {
    const t = await api('/api/tasks/' + id);
    showModal(`<div class="mhead">${avatar(t.agentId, 'lg')}<div><h2>${t.id} · ${esc(t.title)}</h2><p>${esc(t.agentName)}</p></div></div>
<div class="row">${pill(t.status)} ${prio(t.priority)} <span class="muted">type ${esc(t.type)}</span></div>
${t.description ? `<h4>Description</h4><p>${linkify(t.description).replace(/\n/g, '<br>')}</p>` : ''}
${t.blockedReason ? `<h4>Blocked because</h4><p class="reason">${linkify(t.blockedReason).replace(/\n/g, '<br>')}</p><button class="btn primary" data-act="retry" data-id="${t.id}">Retry task</button>` : ''}
${t.output ? `<h4>Output</h4><pre class="out">${linkify(t.output)}</pre>` : ''}${t.outputLink ? `<p>Result: ${linkify(t.outputLink)}</p>` : ''}
<h4>Timestamps</h4><table class="tbl small"><tr><td>Created</td><td>${fmt(t.createdAt)}</td><td>Assigned by</td><td>${esc(t.assignedBy)}</td></tr><tr><td>Started</td><td>${fmt(t.startedAt)}</td><td>Deadline</td><td>${t.deadline || '—'}</td></tr><tr><td>Completed</td><td>${fmt(t.completedAt)}</td><td>Duration</td><td>${t.durationMin != null ? t.durationMin + ' min' : '—'}</td></tr><tr><td>Ledger sync</td><td colspan="3">${t.ledgerSyncedAt ? fmt(t.ledgerSyncedAt) : '<span class="muted">not synced (sheet not configured or pending)</span>'}</td></tr></table>
<h4>Status history</h4><ol class="hist">${(t.history || []).map(h => `<li>${pill(h.status)} ${fmt(h.at)} <span class="muted">by ${esc(h.by)}</span>${h.note ? ` — ${esc(h.note)}` : ''}</li>`).join('')}</ol>
${t.parent ? `<p>Parent: <a href="#task/${t.parent.id}">${t.parent.id} ${esc(t.parent.title)}</a></p>` : ''}${t.children?.length ? `<h4>Hand-offs</h4><ul>${t.children.map(c => `<li><a href="#task/${c.id}">${c.id}</a> ${esc(c.title)} — ${esc(c.agentName)} ${pill(c.status)}</li>`).join('')}</ul>` : ''}`);
  }
  async function openQa(id) {
    const r = await api('/api/qa/' + id);
    const groups = [...new Set((r.checks || []).map(c => c.group))];
    showModal(`<h2>QA run ${r.id} — ${r.stage}</h2><p><a href="${esc(r.siteUrl)}" target="_blank" rel="noopener">${esc(r.siteUrl)}</a> · ${r.passed}/${(r.checks || []).length} passed · ${r.criticalFailed} critical failures · ${(r.ms / 1000).toFixed(1)}s</p>
${groups.map(g => `<h4>${esc(g)}</h4><ul class="checks">${r.checks.filter(c => c.group === g).map(c => `<li class="${c.pass ? 'pass' : (c.critical ? 'fail' : 'warnc')}">${c.pass ? '✔' : '✘'} ${esc(c.name)} <small class="muted">${esc(c.detail)}</small></li>`).join('')}</ul>`).join('')}`);
  }
  function showModal(inner) { $('#modalBody').innerHTML = inner; $('#modal').hidden = false; }
  function closeModal() { $('#modal').hidden = true; if (/^#(task|qa)\//.test(location.hash)) history.replaceState(null, '', '#' + view); }
  $('#modalClose').addEventListener('click', closeModal);
  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

  function huntModal() {
    showModal(`<h2>Find businesses without a website</h2><p class="muted">Bekzod (Lead Scout) searches OpenStreetMap; the top results get a demo site and an offer automatically.</p>
<form id="huntForm" class="form-grid"><label>City<input name="city" value="Tashkent" required></label><label>Category<select name="category"><option value="">Any local business</option><option value="cafe|restaurant|fast_food">Cafés &amp; restaurants</option><option value="hairdresser|beauty">Beauty &amp; barbers</option><option value="dentist|clinic|doctors">Dentists &amp; clinics</option><option value="car_repair|car_wash|tyres">Auto services</option><option value="bakery|florist|clothes|furniture">Shops</option><option value="kindergarten|driving_school|language_school">Education</option></select></label>
<label>How many leads<input name="limit" type="number" min="1" max="50" value="10"></label><label>Auto demos for top<input name="mockups" type="number" min="0" max="10" value="3"></label><div class="span2"><button class="btn primary">Start lead hunt</button></div></form>`);
    $('#huntForm').addEventListener('submit', async (e) => { e.preventDefault(); const t = await api('/api/hunt', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast(`${t.id} assigned to Bekzod`, 'ok'); location.hash = '#board'; closeModal(); });
  }

  // ------------------------------------------------------------- events
  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const a = el.dataset.act; const id = el.dataset.id;
    try {
      if (a === 'hunt-open') huntModal();
      if (a === 'daily-now') { const t = await api('/api/report/daily', { method: 'POST' }); toast(`${t.id}: Aziza is preparing the daily report`, 'ok'); }
      if (a === 'chat-with' && !e.target.closest('a')) { chatThread = id; location.hash = '#chat'; }
      if (a === 'mode') { boardMode = el.dataset.m; render(); }
      if (a === 'clear-filters') { Object.keys(filters).forEach(k => filters[k] = ''); render(); }
      if (a === 'open-task') location.hash = '#task/' + id;
      if (a === 'thread') { chatThread = id; render(); }
      if (a === 'sample') { $('#chatInput').value = el.dataset.q; $('#chatInput').focus(); }
      if (a === 'mockup') { await api(`/api/leads/${id}/mockup`, { method: 'POST' }); toast('Malika is designing the demo', 'ok'); render(); }
      if (a === 'publish') { await api(`/api/posts/${id}/publish`, { method: 'POST' }); toast('Marked as published', 'ok'); render(); }
      if (a === 'copy-post') { const p = main._posts.find(x => x.id === id); await navigator.clipboard.writeText(`${p.title}\n\n${p.body}`); toast('Post copied'); }
      if (a === 'approve' || a === 'reject') { await api('/api/approvals/' + id, { method: 'POST', body: { decision: a } }); toast(a === 'approve' ? 'Approved' : 'Rejected', 'ok'); await loadState(); render(); }
      if (a === 'retry') { await api(`/api/tasks/${id}/retry`, { method: 'POST' }); toast(`${id} re-queued`, 'ok'); openTask(id); }
      if (a === 'samples') { const ids = await api('/api/testlab/sample-tasks', { method: 'POST' }); toast(`${ids.length} sample tasks assigned (${ids[0]}…)`, 'ok'); }
      if (a === 'resync') { await api('/api/ledger/resync', { method: 'POST' }); toast('Ledger re-sync started'); }
    } catch (err) { toast(err.message, 'err'); }
  });
  document.addEventListener('change', (e) => { const f = e.target.dataset.filter; if (f) { filters[f] = e.target.value; render(); } });
  document.addEventListener('input', (e) => { if (e.target.dataset.filter === 'q') { clearTimeout(window._qt); window._qt = setTimeout(() => { filters.q = e.target.value; render().then(() => { const s = document.querySelector('[data-filter="q"]'); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }); }, 400); } });
  $('#logout').addEventListener('click', async () => { await api('/api/logout', { method: 'POST' }); location.href = '/login'; });

  // ------------------------------------------------------------- routing & live updates
  async function render() {
    const base = view.startsWith('reports') ? 'reports' : view;
    document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.dataset.v === base));
    if (document.activeElement?.closest?.('#assignForm, #chatForm, #leadForm, .modal')) return; // don't clobber typing
    try { await (views[base] || views.overview)(); } catch (e) { if (e.message !== 'signed out') main.innerHTML = `<div class="warn">Error: ${esc(e.message)}</div>`; }
  }
  async function route() {
    const h = location.hash.slice(1) || 'overview';
    if (h.startsWith('task/')) { if (!S) await loadState(); return openTask(h.slice(5)); }
    if (h.startsWith('qa/')) { if (!S) await loadState(); return openQa(h.slice(3)); }
    view = h; await loadState(); render();
  }
  window.addEventListener('hashchange', route);

  let pending = null;
  function connect() {
    const es = new EventSource('/api/events');
    es.onopen = () => $('#live').className = 'live on';
    es.onerror = () => $('#live').className = 'live off';
    es.addEventListener('change', (ev) => {
      const d = JSON.parse(ev.data);
      if (d.col === 'tasks' && d.status && d.status !== 'Queued') { if (d.status === 'Completed' || d.status === 'Blocked') toast(`${d.id} → ${d.status}`, d.status === 'Blocked' ? 'err' : 'ok'); }
      if (['logs', 'emails', 'meta'].includes(d.col) && view !== 'logs') return;
      clearTimeout(pending); pending = setTimeout(async () => { await loadState(); if ($('#modal').hidden) render(); else if (/^#task\//.test(location.hash) && d.col === 'tasks' && location.hash.slice(6) === d.id) openTask(d.id); }, 500);
    });
  }
  route(); connect();
})();
