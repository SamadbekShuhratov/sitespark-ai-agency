// Application wiring: HTTP router, Boss API, SSE live updates, schedulers.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { createDb } from './db.js';
import { createLogger } from './log.js';
import { initAuth, attemptLogin, currentUser, logoutCookie, sameOrigin } from './auth.js';
import { createLedger, createMailer, createLlm } from './bridges.js';
import { createEngine, STATUSES, PRIORITIES } from './engine.js';
import { EMPLOYEES, byId, agentName } from './employees.js';
import { agencySummary, employeeReport, series, csvExport } from './reports.js';
import { chat } from './chat.js';
import { createPublicRoutes, resetSiteRate } from './public.js';
import { createLandingRoutes, leadProgress, CATEGORIES } from './landing.js';
import { decrypt } from './util.js';
import { prettyCategory } from './sitegen/content.js';
import { pm } from './agents/pm.js';
import { scout } from './agents/scout.js';
import { designer } from './agents/designer.js';
import { sales } from './agents/sales.js';
import { contracts } from './agents/contracts.js';
import { developer } from './agents/developer.js';
import { qa } from './agents/qa.js';
import { devops } from './agents/devops.js';
import { html, json, send, redirect, readBody, baseUrlFrom, dayKey, localHour, isToday, esc, fmtLocal, parseDeadline, inLastDays } from './util.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATIC = path.join(ROOT, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };
const DASH_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

export function createApp(opts = {}) {
  const dataFile = 'dataFile' in opts ? opts.dataFile : path.join(config.dataDir, 'sitespark.json');
  const db = createDb(dataFile);
  const log = createLogger(db, { quiet: opts.quiet });
  initAuth(log);
  const ledger = createLedger({ db, log, agentName });
  const mailer = createMailer({ db, log });
  const llm = createLlm({ log });
  let knownBase = config.publicBaseUrl.replace(/\/$/, '') || db.getMeta('baseUrl') || `http://localhost:${config.port}`;
  const baseUrl = () => knownBase;
  const ctxBase = { db, log, ledger, mailer, llm, config, baseUrl, cleanupQa: (slug) => { resetSiteRate(slug); for (const m of db.find('messages', m => m.slug === slug && m.qaRun)) db.remove('messages', m.id); }, ...(opts.ctx || {}) };
  const agents = { pm, scout, designer, sales, contracts, developer, qa, devops };
  const engine = createEngine({ db, log, ledger, agents, ctxBase });
  const ctx = { ...ctxBase, engine };
  const publicRoutes = [...createLandingRoutes({ db, engine, config, log }), ...createPublicRoutes({ db, engine, config, log, mailer, baseUrl })];

  // ---------- SSE live updates ----------
  const clients = new Set();
  db.events.on('change', ({ col, doc }) => {
    if (col === 'logs' && doc?.level !== 'error') return;
    const msg = `event: change\ndata: ${JSON.stringify({ col, id: doc?.id, status: doc?.status })}\n\n`;
    for (const c of clients) c.write(msg);
  });

  const strip = (p) => { if (!p) return p; const { files, adminHash, adminSecret, ...rest } = p; return { ...rest, fileCount: files ? Object.keys(files).length : 0 }; };
  const taskView = (t) => t && ({ ...t, agentName: agentName(t.agentId) });

  // ---------- Boss API ----------
  const api = [];
  const on = (method, re, fn) => api.push({ method, re, fn });
  on('GET', /^\/api\/me$/, (req, res) => json(res, 200, { user: currentUser(req), agency: config.agencyName }));
  on('GET', /^\/api\/state$/, (req, res) => json(res, 200, {
    agency: config.agencyName, timezone: config.timezone, today: dayKey(), baseUrl: baseUrl(),
    employees: employeeReport(db, 'daily').map(e => ({ ...e, ...byId(e.id), kpisToday: e.kpis })),
    statuses: STATUSES, priorities: PRIORITIES,
    integrations: { ledger: ledger.status(), email: mailer.enabled(), llm: llm.enabled(), netlify: !!config.netlifyToken, bossEmail: !!config.bossEmail, socialWebhook: !!config.postsWebhookUrl },
    releases: config.releases, pendingApprovals: db.count('approvals', a => a.status === 'Pending'),
    counts: { tasks: db.count('tasks'), leads: db.count('leads'), live: db.count('projects', p => p.status === 'Live') }
  }));
  on('GET', /^\/api\/tasks$/, (req, res, m, url) => {
    const q = url.searchParams; const s = (k) => q.get(k) || '';
    let list = db.all('tasks');
    if (s('agent')) list = list.filter(t => t.agentId === s('agent'));
    if (s('status')) list = list.filter(t => t.status === s('status'));
    if (s('priority')) list = list.filter(t => t.priority === s('priority'));
    if (s('from')) list = list.filter(t => dayKey(t.createdAt) >= s('from'));
    if (s('to')) list = list.filter(t => dayKey(t.createdAt) <= s('to'));
    if (s('q')) { const k = s('q').toLowerCase(); list = list.filter(t => `${t.id} ${t.title} ${t.description}`.toLowerCase().includes(k)); }
    json(res, 200, list.slice().reverse().slice(0, 500).map(({ history, output, ...t }) => ({ ...t, agentName: agentName(t.agentId), outputPreview: (output || '').slice(0, 160) })));
  });
  on('GET', /^\/api\/tasks\/(T-\d+)$/, (req, res, [id]) => {
    const t = db.get('tasks', id); if (!t) return json(res, 404, { error: 'not found' });
    json(res, 200, { ...taskView(t), children: db.find('tasks', x => x.parentId === id).map(taskView), parent: taskView(db.get('tasks', t.parentId)) });
  });
  on('POST', /^\/api\/tasks$/, async (req, res) => {
    const b = await readBody(req);
    if (!b.title || !byId(b.agentId)) return json(res, 400, { error: 'title and a valid agentId are required' });
    const t = engine.assign({ title: b.title, description: b.description || '', agentId: b.agentId, priority: b.priority, deadline: b.deadline || parseDeadline(b.description) || null, assignedBy: 'Boss', type: b.type || 'freeform', payload: b.payload || {} });
    json(res, 201, taskView(t));
  });
  on('POST', /^\/api\/tasks\/(T-\d+)\/retry$/, (req, res, [id]) => { const t = engine.retry(id); t ? json(res, 200, t) : json(res, 400, { error: 'Only blocked tasks can be retried' }); });
  on('POST', /^\/api\/hunt$/, async (req, res) => {
    const b = await readBody(req);
    const city = String(b.city || config.defaultCity).slice(0, 40); const limit = Math.min(50, Math.max(1, Number(b.limit) || config.leadsPerRun));
    const t = engine.assign({ agentId: 'scout', type: 'find_leads', title: `Find ${limit} ${b.category || 'local businesses'} without a website in ${city}`, priority: 'High', assignedBy: 'Boss', payload: { city, category: b.category || null, limit, mockups: Number.isFinite(+b.mockups) ? +b.mockups : config.autoMockupsPerRun } });
    json(res, 201, t);
  });
  // ---------- Test Lab: every client-side link + inbox credentials, manual leads, sample tasks ----------
  on('GET', /^\/api\/testlab$/, (req, res) => json(res, 200, {
    categories: CATEGORIES,
    leads: db.all('leads').slice().reverse().map(l => {
      const g = leadProgress(db, l);
      const pw = g.proj?.adminSecret ? decrypt(g.proj.adminSecret) : null;
      return { id: l.id, name: l.name, source: l.source, status: l.status, current: g.current, done: g.done,
        links: { ...g.links, status: l.requestToken ? `/r/${l.requestToken}` : null, inbox: g.proj?.adminHash ? `/sites/${g.proj.slug}/admin` : null },
        inboxLogin: pw ? { user: g.proj.adminUser, password: pw } : null, qa: { preview: g.proj?.qaPreview || null, production: g.proj?.qaProduction || null } };
    })
  }));
  on('POST', /^\/api\/leads$/, async (req, res) => {
    const b = await readBody(req);
    const name = String(b.name || '').trim().slice(0, 80); if (name.length < 2) return json(res, 400, { error: 'Business name is required' });
    const category = CATEGORIES.some(([v]) => v === b.category) ? b.category : 'office:company';
    const lead = db.insert('leads', { name, nameLatin: '', category, categoryLabel: prettyCategory(category), phone: String(b.phone || '').slice(0, 30), email: String(b.email || '').slice(0, 120),
      address: String(b.address || '').slice(0, 160), city: String(b.city || config.defaultCity).slice(0, 40), hours: '', socials: {}, source: 'Manual entry (Boss)', sourceId: `manual/${Date.now()}`, sourceUrl: '', score: 5, status: 'New' });
    if (b.mockup !== false && b.mockup !== 'false') engine.assign({ agentId: 'designer', type: 'build_mockup', title: `Demo website for ${name}`, description: `Lead ${lead.id} added manually by the Boss`, priority: 'High', assignedBy: 'Boss', payload: { leadId: lead.id }, dedupeKey: `mockup:${lead.id}` });
    json(res, 201, lead);
  });
  on('POST', /^\/api\/testlab\/sample-tasks$/, (req, res) => {
    const samples = [
      ['pm', 'Audit all employees and flag stuck or overdue work', 'audit'],
      ['scout', `Find 5 businesses without a website in ${config.defaultCity}`, 'freeform'],
      ['designer', 'Write 1 LinkedIn post and 1 Instagram post about our free demo offer', 'freeform'],
      ['sales', 'Review the sales funnel and suggest next follow-ups', 'freeform'],
      ['contracts', 'Summarise contracts: signed, awaiting signature, waiting for intake', 'freeform'],
      ['developer', 'Review current builds and report status', 'freeform'],
      ['qa', 'Summarise QA results across all sites', 'freeform'],
      ['devops', 'Report live sites, deployments and the support desk', 'freeform']
    ];
    json(res, 201, samples.map(([agentId, title, type]) => engine.assign({ agentId, title, type, priority: 'Low', assignedBy: 'Boss (Test Lab)' }).id));
  });
  on('GET', /^\/api\/leads$/, (req, res) => json(res, 200, db.all('leads').slice().reverse()));
  on('POST', /^\/api\/leads\/(L-\d+)\/mockup$/, (req, res, [id]) => {
    const l = db.get('leads', id); if (!l) return json(res, 404, { error: 'not found' });
    json(res, 201, engine.assign({ agentId: 'designer', type: 'build_mockup', title: `Demo website for ${l.name}`, description: `Lead ${l.id}`, priority: 'High', assignedBy: 'Boss', payload: { leadId: id }, dedupeKey: `mockup:${id}` }));
  });
  on('GET', /^\/api\/pipeline$/, (req, res) => json(res, 200, {
    proposals: db.all('proposals').map(p => ({ ...p, lead: db.get('leads', p.leadId)?.name })).reverse(),
    contracts: db.all('contracts').map(({ text, ...c }) => ({ ...c, lead: db.get('leads', c.leadId)?.name })).reverse(),
    projects: db.all('projects').map(strip).reverse(), mockups: db.all('mockups').map(({ html: h, ...m }) => ({ ...m, lead: db.get('leads', m.leadId)?.name })).reverse(),
    tickets: db.all('tickets').slice().reverse(), deployments: db.all('deployments').slice().reverse()
  }));
  on('GET', /^\/api\/posts$/, (req, res) => json(res, 200, db.all('posts').slice().reverse()));
  on('POST', /^\/api\/posts\/(S-\d+)\/publish$/, (req, res, [id]) => {
    const p = db.update('posts', id, { status: 'Published', publishedAt: new Date().toISOString(), publishedBy: 'Boss (manual)' });
    p ? json(res, 200, p) : json(res, 404, { error: 'not found' });
  });
  on('GET', /^\/api\/reports$/, (req, res, m, url) => json(res, 200, { summary: agencySummary(db, url.searchParams.get('range') === 'weekly' ? 'weekly' : 'daily'), series: series(db, 14) }));
  on('GET', /^\/api\/export\/(tasks|leads|report)\.csv$/, (req, res, [kind], url) => send(res, 200, csvExport(db, kind, url.searchParams.get('range') || 'weekly'), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="sitespark-${kind}-${dayKey()}.csv"` }));
  on('GET', /^\/api\/chat\/([a-z]+)$/, (req, res, [thread]) => { if (!byId(thread)) return json(res, 404, { error: 'unknown thread' }); json(res, 200, db.find('chats', c => c.thread === thread).slice(-200)); });
  on('POST', /^\/api\/chat\/([a-z]+)$/, async (req, res, [thread]) => {
    if (!byId(thread)) return json(res, 404, { error: 'unknown thread' });
    const b = await readBody(req); if (!String(b.text || '').trim()) return json(res, 400, { error: 'empty message' });
    json(res, 200, await chat(ctx, thread, b.text));
  });
  on('GET', /^\/api\/approvals$/, (req, res) => json(res, 200, db.all('approvals').slice().reverse()));
  on('POST', /^\/api\/approvals\/(A-\d+)$/, async (req, res, [id]) => {
    const a = db.get('approvals', id); if (!a || a.status !== 'Pending') return json(res, 400, { error: 'not pending' });
    const b = await readBody(req);
    if (b.decision !== 'approve') { db.update('approvals', id, { status: 'Rejected', decidedAt: new Date().toISOString() }); return json(res, 200, db.get('approvals', id)); }
    db.update('approvals', id, { status: 'Approved', decidedAt: new Date().toISOString() });
    if (a.kind === 'send_email') {
      const e = await mailer.releaseHeld(a.emailId);
      if (e?.status === 'sent' && a.proposalId) db.update('proposals', a.proposalId, { status: 'Sent', sentAt: new Date().toISOString() });
      db.update('approvals', id, { result: e?.status, error: e?.error });
    }
    if (a.kind === 'buy_domain') engine.assign({ agentId: 'devops', type: 'connect_domain', title: `Connect domain for ${db.get('projects', a.projectId)?.brief.name}`, priority: 'High', assignedBy: 'Boss (approval)', payload: { projectId: a.projectId } });
    json(res, 200, db.get('approvals', id));
  });
  on('GET', /^\/api\/logs$/, (req, res, m, url) => { const lv = url.searchParams.get('level'); json(res, 200, db.find('logs', l => !lv || l.level === lv).slice(-300).reverse()); });
  on('GET', /^\/api\/qa\/(Q-\d+)$/, (req, res, [id]) => { const r = db.get('qaRuns', id); r ? json(res, 200, r) : json(res, 404, { error: 'not found' }); });
  on('GET', /^\/api\/emails$/, (req, res) => json(res, 200, db.all('emails').slice(-100).reverse().map(({ html: h, ...e }) => e)));
  on('POST', /^\/api\/report\/daily$/, (req, res) => json(res, 201, engine.assign({ agentId: 'pm', type: 'daily_report', title: `Daily status email — ${dayKey()} (manual)`, priority: 'High', assignedBy: 'Boss' })));
  on('POST', /^\/api\/ledger\/resync$/, async (req, res) => { ledger.resyncAll(); json(res, 202, ledger.status()); });

  // ---------- printable report (Save as PDF) ----------
  function printable(range) {
    const s = agencySummary(db, range);
    const kv = (o) => Object.entries(o).map(([k, v]) => `<td><b>${v}</b><br><small>${esc(k)}</small></td>`).join('');
    return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(config.agencyName)} ${range} report ${dayKey()}</title><link rel="stylesheet" href="/static/print.css"></head><body>
<button class="noprint" id="printBtn">Print / Save as PDF</button><script src="/static/print.js"></script>
<h1>${esc(config.agencyName)} — ${range === 'weekly' ? 'Weekly (last 7 days)' : 'Daily'} report</h1><p>Generated ${fmtLocal(s.generatedAt)} (${config.timezone})</p>
<h2>Tasks</h2><table><tr>${kv(s.tasks)}</tr></table><h2>Pipeline</h2><table><tr>${kv(s.pipeline)}</tr></table>
<h2>Revenue · Posts · Support</h2><table><tr>${kv({ 'Signed $': s.revenue.signed, 'MRR $': s.revenue.mrr, 'Posts created': s.posts.created, 'Posts published': s.posts.published, 'Tickets received': s.support.received, 'Resolved': s.support.resolved, 'Escalated': s.support.escalated })}</tr></table>
<h2>Employees</h2><table class="list"><tr><th>Employee</th><th>Completed</th><th>Pending</th><th>Blocked</th><th>Avg min</th><th>KPIs</th></tr>${s.employees.map(e => `<tr><td><b>${esc(e.name)}</b><br><small>${esc(e.title)}</small></td><td>${e.completed}</td><td>${e.pending}</td><td>${e.blocked}</td><td>${e.avgCompletionMin}</td><td>${Object.entries(e.kpis).map(([k, v]) => `${esc(k)}: ${v}`).join('<br>')}</td></tr>`).join('')}</table>
<h2>Blocked tasks</h2>${s.blockedTasks.map(b => `<p><b>${b.id}</b> ${esc(b.title)} — ${esc(b.agent)}: ${esc(b.reason)}</p>`).join('') || '<p>None</p>'}
<h2>Leads today</h2><table class="list"><tr><th>Name</th><th>Category</th><th>Phone</th><th>Source</th><th>Status</th></tr>${s.leadsToday.map(l => `<tr><td>${esc(l.name)}</td><td>${esc(l.category)}</td><td>${esc(l.phone)}</td><td>${esc(l.source)}</td><td>${esc(l.status)}</td></tr>`).join('')}</table></body></html>`;
  }

  // ---------- scheduler ----------
  function scheduleTick() {
    const today = dayKey(); const h = localHour();
    const has = (type) => db.findOne('tasks', t => t.type === type && isToday(t.createdAt) && t.assignedBy === 'Scheduler');
    if (h >= config.dailyReportHour && db.getMeta('lastDailyReport') !== today && !has('daily_report'))
      engine.assign({ agentId: 'pm', type: 'daily_report', title: `Daily status email — ${today}`, priority: 'High', assignedBy: 'Scheduler' });
    if (h >= 13 && !has('audit')) engine.assign({ agentId: 'pm', type: 'audit', title: `Midday audit of all employees — ${today}`, priority: 'Medium', assignedBy: 'Scheduler' });
    if (config.autopilot && h >= config.autopilotHour && !has('find_leads'))
      engine.assign({ agentId: 'scout', type: 'find_leads', title: `Daily lead hunt in ${config.defaultCity}`, priority: 'Medium', assignedBy: 'Scheduler', payload: { city: config.defaultCity, limit: config.leadsPerRun } });
  }
  let lastSnap = 0; let dirty = false;
  db.events.on('change', ({ col }) => { if (col !== 'logs') dirty = true; });
  async function snapshotTick() {
    if (!ledger.enabled() || !dirty || Date.now() - lastSnap < 10 * 60_000) return;
    try { const s = db.snapshot(); s.logs = s.logs.slice(-200); await ledger.snapshot(s); lastSnap = Date.now(); dirty = false; } catch (e) { log.warn('snapshot', 'Drive snapshot failed', { error: e.message }); }
  }

  // ---------- router ----------
  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    const started = Date.now();
    res.req = req;
    res.on('finish', () => {
      if (p.startsWith('/static/') || p === '/api/events') return;
      const entry = { method: req.method, path: p, status: res.statusCode, ms: Date.now() - started };
      if (res.statusCode >= 500) log.error('http', `${req.method} ${p} → ${res.statusCode}`, entry);
      else if (res.statusCode >= 400 && !p.startsWith('/sites/')) log.warn('http', `${req.method} ${p} → ${res.statusCode}`, entry);
    });
    if (!config.publicBaseUrl && req.headers.host && !/^(localhost|127\.)/.test(req.headers.host) && knownBase !== baseUrlFrom(req)) { knownBase = baseUrlFrom(req); db.setMeta('baseUrl', knownBase); }

    try {
      if (p === '/healthz') return json(res, 200, { ok: true, uptime: Math.round(process.uptime()), tasks: db.count('tasks') });
      if (p.startsWith('/static/')) return serveStatic(res, p.slice(8));
      if (p === '/login' && req.method === 'GET') return currentUser(req) ? redirect(res, '/app') : serveStatic(res, 'login.html', { 'Content-Security-Policy': DASH_CSP });
      if (p === '/api/login' && req.method === 'POST') {
        if (!sameOrigin(req)) return json(res, 403, { error: 'Bad origin' });
        const b = await readBody(req, 5000);
        const r = attemptLogin(req, b.username, b.password);
        if (!r.ok) { log.warn('auth', 'Failed login', { ip: req.socket.remoteAddress }); return json(res, r.status, { error: r.error }); }
        log.info('auth', 'Boss signed in');
        return json(res, 200, { ok: true }, { 'Set-Cookie': r.cookie });
      }
      if (p === '/api/logout' && req.method === 'POST') return json(res, 200, { ok: true }, { 'Set-Cookie': logoutCookie(req) });

      // cron (external scheduler such as Apps Script trigger / cron-job.org keeps free hosts awake)
      if (p.startsWith('/api/cron/')) {
        if (!config.cronSecret || url.searchParams.get('key') !== config.cronSecret) return json(res, 403, { error: 'bad key' });
        if (p === '/api/cron/daily' && db.getMeta('lastDailyReport') === dayKey()) return json(res, 200, { ok: true, already: true });
        if (p === '/api/cron/daily') { const t = engine.assign({ agentId: 'pm', type: 'daily_report', title: `Daily status email — ${dayKey()}`, priority: 'High', assignedBy: 'Scheduler', dedupeKey: `daily:${dayKey()}` }); return json(res, 200, { ok: true, task: t.id }); }
        scheduleTick(); return json(res, 200, { ok: true });
      }
      if (p === '/api/report/daily.json' && url.searchParams.get('key') && url.searchParams.get('key') === config.cronSecret) return json(res, 200, agencySummary(db, 'daily'));

      // public client-facing routes
      for (const r of publicRoutes) {
        if (r.method !== '*' && r.method !== req.method && !(r.method === 'GET' && req.method === 'HEAD')) continue;
        const m = p.match(r.re); if (m) return await r.fn(req, res, m.slice(1), url);
      }

      // ----- everything below is Boss-only -----
      const user = currentUser(req);
      if (p === '/app' || p === '/app/') return user ? serveStatic(res, 'app.html', { 'Content-Security-Policy': DASH_CSP }) : redirect(res, '/login');
      if (p === '/reports/print') return user ? html(res, 200, printable(url.searchParams.get('range') === 'weekly' ? 'weekly' : 'daily'), { 'Content-Security-Policy': DASH_CSP }) : redirect(res, '/login');
      if (p.startsWith('/api/')) {
        if (!user) return json(res, 401, { error: 'Not signed in' });
        if (req.method !== 'GET' && !sameOrigin(req)) return json(res, 403, { error: 'Bad origin (CSRF protection)' });
        if (p === '/api/events') {
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
          res.write('retry: 3000\n\n'); clients.add(res);
          const ping = setInterval(() => res.write(': ping\n\n'), 25000);
          req.on('close', () => { clearInterval(ping); clients.delete(res); });
          return;
        }
        for (const r of api) { if (r.method !== req.method) continue; const m = p.match(r.re); if (m) return await r.fn(req, res, m.slice(1), url); }
        return json(res, 404, { error: 'Unknown API route' });
      }
      return html(res, 404, '<!doctype html><title>Not found</title><h1>404 — not found</h1><p><a href="/">Home</a></p>');
    } catch (e) {
      log.error('http', `Unhandled error on ${req.method} ${p}: ${e.message}`, { stack: e.stack?.split('\n').slice(0, 4).join(' | ') });
      if (!res.headersSent) json(res, e.status || 500, { error: e.status ? e.message : 'Internal error' });
    }
  }

  function serveStatic(res, rel, extra = {}) {
    const file = path.normalize(path.join(STATIC, rel));
    if (!file.startsWith(STATIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return html(res, 404, 'Not found');
    send(res, 200, fs.readFileSync(file), { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': rel.endsWith('.html') ? 'no-store' : 'public, max-age=120', ...extra });
  }

  const server = http.createServer(handle);
  server.headersTimeout = 20000; server.requestTimeout = 30000;
  let intervals = [];
  return {
    server, db, engine, ctx, log, ledger, mailer,
    async start(port = config.port) {
      if (db.isEmpty() && ledger.enabled()) {
        try { const snap = await ledger.loadSnapshot(); if (snap?.tasks?.length) { db.restore(snap); log.info('boot', `Restored ${snap.tasks.length} tasks from Drive snapshot`); } } catch (e) { log.warn('boot', 'No snapshot restored', { error: e.message }); }
      }
      engine.start();
      if (!opts.noScheduler) intervals = [setInterval(scheduleTick, 60_000), setInterval(snapshotTick, 60_000)];
      await new Promise(r => server.listen(port, r));
      log.info('boot', `${config.agencyName} listening on :${server.address().port} (${config.timezone})`);
      return server.address().port;
    },
    async stop() { engine.stop(); intervals.forEach(clearInterval); for (const c of clients) c.end(); await new Promise(r => server.close(r)); db.flush(); },
    setBaseUrl(u) { knownBase = u; }
  };
}
