// End-to-end test of the whole agency over real HTTP:
// auth + CSRF, lead hunt -> demo -> offer -> client accepts -> e-sign -> intake ->
// build -> QA (preview) -> deploy -> QA (production) -> handover, chat answers,
// reports and CSV export. The only stub is the OpenStreetMap response (no network in CI).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.BOSS_PASSWORD = 'correct-horse';
process.env.SESSION_SECRET = 'test-secret';
process.env.CRON_SECRET = 'cron-test';
const { config } = await import('../src/config.js');
config.minWorkMs = 30; config.tickMs = 200; config.bossEmail = '';
const { createApp } = await import('../src/app.js');

const OSM = [
  { type: 'node', id: 101, lat: 41.31, lon: 69.28, tags: { name: 'Choyxona Navro‘z', amenity: 'cafe', phone: '+998 90 111 22 33', 'addr:street': 'Amir Temur', 'addr:housenumber': '12', opening_hours: 'Mo-Su 08:00-23:00' } },
  { type: 'node', id: 102, lat: 41.32, lon: 69.25, tags: { name: 'Lola Beauty', shop: 'hairdresser', phone: '+998 93 444 55 66' } },
  { type: 'way', id: 103, center: { lat: 41.30, lon: 69.24 }, tags: { name: 'AutoServis Bek', shop: 'car_repair' } },
  { type: 'node', id: 104, tags: { amenity: 'cafe' } } // unnamed -> ignored
];

let app, base, cookie = '';
const H = (extra = {}) => ({ 'Content-Type': 'application/json', Origin: base, ...(cookie ? { Cookie: cookie } : {}), ...extra });
const call = async (path, opt = {}) => { const r = await fetch(base + path, { redirect: 'manual', ...opt, headers: H(opt.headers) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { status: r.status, body: j, headers: r.headers }; };
const form = (path, data) => fetch(base + path, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(data) });

before(async () => {
  app = createApp({ dataFile: null, quiet: true, noScheduler: true, ctx: { fetchPlaces: async () => OSM } });
  const port = await app.start(0);
  base = `http://127.0.0.1:${port}`; app.setBaseUrl(base);
});
after(async () => { await app.stop(); });

test('auth: protected routes, wrong password, CSRF, login', async () => {
  assert.equal((await call('/api/state')).status, 401);
  const app1 = await fetch(base + '/app', { redirect: 'manual' }); assert.equal(app1.status, 302); assert.equal(app1.headers.get('location'), '/login');
  assert.equal((await call('/api/login', { method: 'POST', body: JSON.stringify({ username: 'boss', password: 'nope' }) })).status, 401);
  assert.equal((await call('/api/login', { method: 'POST', headers: { Origin: 'https://evil.example' }, body: JSON.stringify({ username: 'boss', password: 'correct-horse' }) })).status, 403);
  const ok = await call('/api/login', { method: 'POST', body: JSON.stringify({ username: 'boss', password: 'correct-horse' }) });
  assert.equal(ok.status, 200);
  const sc = ok.headers.get('set-cookie'); assert.match(sc, /HttpOnly/); assert.match(sc, /SameSite=Strict/);
  cookie = sc.split(';')[0];
  assert.equal((await call('/api/state')).status, 200);
  assert.equal((await call('/api/tasks', { method: 'POST', headers: { Origin: 'https://evil.example' }, body: '{}' })).status, 403, 'cross-origin POST blocked');
  const page = await fetch(base + '/app', { headers: { Cookie: cookie } });
  assert.equal(page.status, 200); assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
});

test('full client pipeline: lead → demo → offer → contract → build → QA → live', async () => {
  const hunt = await call('/api/hunt', { method: 'POST', body: JSON.stringify({ city: 'Tashkent', limit: 5, mockups: 2 }) });
  assert.equal(hunt.status, 201);
  assert.ok(await app.engine.idle(20000));
  const leads = (await call('/api/leads')).body;
  assert.equal(leads.length, 3, 'unnamed OSM element ignored');
  assert.equal(leads[leads.length - 1].source, 'OpenStreetMap');
  const props = (await call('/api/pipeline')).body.proposals;
  assert.equal(props.length, 2, 'top-2 leads got demo + offer');
  const prop = props.find(p => p.lead === 'Choyxona Navro‘z');
  assert.equal(prop.status, 'Ready (manual contact)', 'no email → call script');

  // demo + proposal pages are public
  const mock = (await call('/api/pipeline')).body.mockups.find(m => m.lead === 'Choyxona Navro‘z');
  const demo = await fetch(`${base}/demo/${mock.slug}`); assert.equal(demo.status, 200); assert.match(await demo.text(), /see prices/);
  assert.equal((await fetch(`${base}/p/${prop.token}`)).status, 200);

  // client accepts, signs, fills intake
  assert.equal((await form(`/p/${prop.token}/accept`, { package: 'business', plan: 'care', name: 'Dilnoza Karimova', email: 'owner@example.com' })).status, 303);
  assert.ok(await app.engine.idle(10000));
  const contract = (await call('/api/pipeline')).body.contracts[0];
  assert.equal(contract.status, 'Awaiting signature'); assert.equal(contract.price, 349);
  const badSign = await form(`/c/${contract.token}/sign`, { name: 'D' }); assert.equal(badSign.status, 400);
  assert.equal((await form(`/c/${contract.token}/sign`, { agree: 'yes', name: 'Dilnoza Karimova' })).status, 303);
  assert.equal((await form(`/intake/${contract.token}`, { businessName: 'Choyxona Navro‘z', tagline: 'Plov every day since morning', about: 'Family tea house.', services: 'Plov — 35 000 so‘m\nShashlik — 18 000 so‘m', phone: '+998 90 111 22 33', email: '', lang: 'uz' })).status, 303);
  assert.ok(await app.engine.idle(60000), 'pipeline finished');

  const proj = (await call('/api/pipeline')).body.projects[0];
  assert.equal(proj.status, 'Live', JSON.stringify(app.db.all('tasks').filter(t => t.status === 'Blocked').map(t => t.blockedReason)));
  assert.equal(proj.fileCount >= 9, true);
  assert.ok(proj.adminHash === undefined, 'secrets not exposed by API');
  for (const id of [proj.qaPreview, proj.qaProduction]) {
    const run = (await call('/api/qa/' + id)).body;
    assert.equal(run.criticalFailed, 0, run.checks.filter(c => !c.pass).map(c => c.name).join(', '));
    assert.ok(run.checks.length >= 30, `ran ${run.checks.length} checks`);
  }
  // QA test messages were cleaned up; real visitor message works
  assert.equal(app.db.count('messages', m => m.qaRun), 0);
  const send = await fetch(`${base}/api/sites/${proj.slug}/contact`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Ali', phone: '+998901112233', message: 'Table for 4?' }) });
  assert.equal(send.status, 201);
  // services from intake appear on the site
  assert.match(await (await fetch(`${base}/sites/${proj.slug}/services.html`)).text(), /Shashlik/);
  // client support ticket -> devops triage -> escalated to developer
  const pw = (await import('../src/util.js')).decrypt(app.db.get('projects', proj.id).adminSecret);
  const auth = 'Basic ' + Buffer.from(`owner:${pw}`).toString('base64');
  const tk = await fetch(`${base}/sites/${proj.slug}/admin/ticket`, { method: 'POST', redirect: 'manual', headers: { Authorization: auth, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'subject=Change+price&body=Please+update+the+plov+price+text' });
  assert.equal(tk.status, 303);
  assert.ok(await app.engine.idle(30000));
  assert.equal(app.db.all('tickets').find(t => t.source === 'client').status, 'Escalated');
  // every task went through the ledger columns
  for (const t of app.db.all('tasks')) { assert.ok(t.id && t.createdAt && t.assignedBy && t.agentId && t.priority && t.status); if (t.status === 'Completed') assert.ok(t.completedAt); }
});

test('chat answers the required questions from real data', async () => {
  const ask = async (text, thread = 'pm') => (await call('/api/chat/' + thread, { method: 'POST', body: JSON.stringify({ text }) })).body.text;
  assert.match(await ask('How many projects/tasks are currently running?'), /\d+ task\(s\) are running/);
  const leads = await ask('What is the status of the sales team? How many leads were generated today? Give me the details.');
  assert.match(leads, /Leads generated today: 3/); assert.match(leads, /Lola Beauty/);
  const created = await ask('Assign a new task to the Content Writer: write 3 LinkedIn posts about our new service, due tomorrow.');
  assert.match(created, /created T-\d+ for Malika/); assert.match(created, /due \d{4}-\d{2}-\d{2}/);
  assert.ok(await app.engine.idle(10000));
  assert.equal(app.db.count('posts', p => p.platform === 'linkedin'), 3);
  const posts = await ask('How many posts were published today, and on which platforms?');
  assert.match(posts, /0 post\(s\) were published today/); assert.match(posts, /3 post\(s\) were written today/);
  const id = app.db.all('posts')[0].id;
  await call(`/api/posts/${id}/publish`, { method: 'POST' });
  assert.match(await ask('How many posts were published today, and on which platforms?'), /1 post\(s\) were published today — linkedin: 1/);
  // force a blocked task and ask about it
  app.ctx.fetchPlaces = undefined;
  const blk = app.engine.assign({ agentId: 'pm', type: 'daily_report', title: 'Daily report (no email configured)', assignedBy: 'Boss' });
  assert.ok(await app.engine.idle(10000));
  assert.equal(app.db.get('tasks', blk.id).status, 'Blocked');
  assert.match(await ask('Which tasks are blocked, and why?'), new RegExp(`${blk.id}[\\s\\S]*BOSS_EMAIL`));
  assert.match(await ask('Which employee completed the most tasks this week?'), /completed the most tasks this week: \d+/);
  assert.match(await ask('What are you working on?', 'qa'), /Kamola/);
  assert.equal((await call('/api/chat/pm')).body.filter(m => m.role === 'boss').length, 7, 'history saved');
});

test('reports, CSV export, retry, board filters', async () => {
  const r = (await call('/api/reports?range=weekly')).body;
  assert.equal(r.summary.employees.length, 8);
  assert.ok(r.summary.pipeline.liveTotal >= 1);
  assert.equal(r.series.days.length, 14);
  const csv = await fetch(base + '/api/export/tasks.csv', { headers: { Cookie: cookie } });
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.match((await csv.text()).split('\n')[0], /^Task ID,Timestamp,Assigned By,Agent Name/);
  assert.equal((await fetch(base + '/reports/print?range=daily', { headers: { Cookie: cookie } })).status, 200);
  const blocked = (await call('/api/tasks?status=Blocked')).body; assert.ok(blocked.length >= 1);
  assert.ok(blocked.every(t => t.status === 'Blocked'));
  assert.ok((await call('/api/tasks?agent=qa')).body.every(t => t.agentId === 'qa'));
  assert.equal((await call(`/api/tasks/${blocked[0].id}/retry`, { method: 'POST' })).status, 200);
  assert.equal((await call('/api/cron/daily?key=wrong')).status, 403);
});

test('customer side: agency website → demo request → status page; Test Lab', async () => {
  const home = await fetch(base + '/'); assert.equal(home.status, 200); assert.match(await home.text(), /Get a free demo/);
  const bad = await form('/request', { business: 'X', name: '' }); assert.equal(bad.status, 400);
  const r = await form('/request', { business: 'Sweet Bakery', category: 'shop:bakery', city: 'Tashkent', name: 'Aziz', phone: '+998901234567' });
  assert.equal(r.status, 303); const status = r.headers.get('location'); assert.match(status, /^\/r\//);
  assert.ok(await app.engine.idle(10000));
  const page = await (await fetch(base + status)).text();
  assert.match(page, /Sweet Bakery/); assert.match(page, /See prices/);
  assert.equal((await form('/request', { business: 'Bot', name: 'Bot', phone: '1', website: 'spam' })).headers.get('location'), '/');
  const lab = (await call('/api/testlab')).body;
  const live = lab.leads.find(l => l.done.live);
  assert.ok(live.inboxLogin.password && live.links.live, 'test lab exposes live links + inbox login to the Boss');
  assert.equal(lab.leads.find(l => l.name === 'Sweet Bakery').current, 'accepted');
  const man = await call('/api/leads', { method: 'POST', body: JSON.stringify({ name: 'Manual Test Shop', category: 'shop:clothes' }) });
  assert.equal(man.status, 201);
  const ids = (await call('/api/testlab/sample-tasks', { method: 'POST' })).body; assert.equal(ids.length, 8);
  assert.ok(await app.engine.idle(20000));
  assert.ok(ids.every(id => ['Completed', 'Blocked'].includes(app.db.get('tasks', id).status)));
  assert.equal((await fetch(base + '/api/testlab')).status, 401, 'Test Lab is Boss-only');
});
