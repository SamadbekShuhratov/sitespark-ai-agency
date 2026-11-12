// Kamola — QA & Security Auditor. Black-box tests a site over real HTTP:
// pages, links, redirects, 404, SEO, security headers, backend form API
// (validation, honeypot, method, rate limit), auth on the client inbox (401/200)
// and the server error log. Preview failures go back to the developer; a pass
// goes to DevOps for launch. Production stage = post-launch smoke test.
import { decrypt } from '../util.js';

export async function runChecks({ siteUrl, apiBase, project, stage = 'preview', fetchImpl = fetch, db, qaId = 'qa' }) {
  const checks = [];
  const add = (group, name, pass, detail = '', critical = true) => checks.push({ group, name, pass: !!pass, detail: String(detail).slice(0, 200), critical });
  const root = siteUrl.replace(/\/?$/, '/');
  const t0 = Date.now();
  const get = async (u, opt = {}) => {
    const s = Date.now();
    try { const r = await fetchImpl(u, { redirect: 'manual', signal: AbortSignal.timeout(15000), ...opt }); const body = opt.method === 'HEAD' ? '' : await r.text(); return { r, body, ms: Date.now() - s }; }
    catch (e) { return { err: e.message, ms: Date.now() - s }; }
  };

  // 1. Pages
  const pages = project.pages.map(p => (p === 'index' ? '' : p + '.html'));
  const bodies = {};
  for (const pg of pages) {
    const x = await get(root + pg);
    const ok = x.r?.status === 200 && /text\/html/.test(x.r.headers.get('content-type') || '');
    add('Pages', `GET /${pg || ''} → 200 html`, ok, x.err || `${x.r?.status} in ${x.ms}ms`);
    add('Performance', `/${pg} responds < 1500 ms`, x.ms < 1500, `${x.ms} ms`, false);
    if (ok) { bodies[pg || 'index'] = x.body; add('Performance', `/${pg} weight < 200 KB`, x.body.length < 200_000, `${(x.body.length / 1024).toFixed(1)} KB`, false); }
  }
  for (const asset of ['assets/style.css', 'assets/site.js', 'robots.txt', 'sitemap.xml']) {
    const x = await get(root + asset); add('Assets', `GET /${asset} → 200`, x.r?.status === 200, x.err || x.r?.status);
  }

  // 2. Links
  const internal = new Set();
  for (const b of Object.values(bodies)) for (const m of b.matchAll(/href="([^"#]+)"/g)) {
    const h = m[1]; if (/^(https?:|mailto:|tel:|\/\/)/.test(h)) continue; internal.add(h);
  }
  const broken = [];
  for (const h of internal) { const x = await get(new URL(h, root).href); if (!x.r || x.r.status >= 400) broken.push(`${h} (${x.r?.status || x.err})`); }
  add('Links', `All ${internal.size} internal links resolve`, broken.length === 0, broken.join(', ') || 'ok');

  // 3. Redirects & 404
  const nf = await get(root + 'this-page-does-not-exist-' + Date.now());
  add('Routing', 'Unknown path → 404 with custom page', nf.r?.status === 404 && /not found/i.test(nf.body || ''), nf.r?.status);
  const idx = await get(root + 'index.html');
  add('Routing', '/index.html → 301 to canonical /', [301, 308].includes(idx.r?.status) && /\/$/.test(idx.r?.headers.get('location') || ''), `${idx.r?.status} → ${idx.r?.headers.get('location') || ''}`);
  if (stage === 'preview') {
    const noSlash = await get(root.replace(/\/$/, ''));
    add('Routing', 'Missing trailing slash → 301', [301, 308].includes(noSlash.r?.status), noSlash.r?.status);
  }
  const u = new URL(root);
  if (stage === 'production' && u.protocol === 'https:' && !/localhost|127\.0\.0\.1/.test(u.hostname)) {
    const http = await get(root.replace(/^https:/, 'http:'));
    add('Routing', 'http:// → https:// redirect', [301, 302, 307, 308].includes(http.r?.status) && /^https:/.test(http.r?.headers.get('location') || ''), `${http.r?.status || http.err}`);
  }

  // 4. Security headers
  const home = await get(root);
  const h = home.r?.headers;
  const hasCsp = !!h?.get('content-security-policy');
  add('Security', 'Content-Security-Policy header', hasCsp, hasCsp ? 'present' : 'missing');
  add('Security', 'X-Content-Type-Options: nosniff', h?.get('x-content-type-options') === 'nosniff');
  add('Security', 'Clickjacking protection (X-Frame-Options / frame-ancestors)', !!h?.get('x-frame-options') || /frame-ancestors/.test(h?.get('content-security-policy') || ''));
  add('Security', 'Referrer-Policy header', !!h?.get('referrer-policy'));
  if (u.protocol === 'https:') add('Security', 'Strict-Transport-Security (HSTS)', !!h?.get('strict-transport-security'), h?.get('strict-transport-security') || 'missing');
  add('Security', 'No server version leak', !/\d/.test(h?.get('server') || '') && !h?.get('x-powered-by'), h?.get('x-powered-by') || h?.get('server') || 'ok', false);

  // 5. SEO / accessibility
  for (const [pg, b] of Object.entries(bodies)) {
    add('SEO', `${pg}: <title> + meta description + viewport + lang`, /<title>[^<]{5,}/.test(b) && /name="description"/.test(b) && /name="viewport"/.test(b) && /<html lang="/.test(b));
    add('SEO', `${pg}: exactly one <h1>`, (b.match(/<h1/g) || []).length === 1, (b.match(/<h1/g) || []).length, false);
    const imgs = [...b.matchAll(/<img\b[^>]*>/g)].map(m => m[0]);
    add('Accessibility', `${pg}: images have alt`, imgs.every(i => /alt="/.test(i)), `${imgs.length} images`, false);
  }

  // 6. Backend API (contact form)
  const api = `${apiBase}/api/sites/${project.slug}/contact`;
  const post = (body) => get(api, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-QA-Run': qaId }, body: JSON.stringify(body) });
  const good = await post({ name: 'QA Test', phone: '+998901234567', message: 'Automated QA message — ignore', kind: 'contact' });
  add('Backend', 'Valid form submission → 201', good.r?.status === 201, good.r?.status || good.err);
  const bad = await post({ name: '', message: '' });
  add('Backend', 'Invalid submission → 400 validation error', bad.r?.status === 400, bad.r?.status);
  const spam = await post({ name: 'Bot', phone: '1', message: 'x', website: 'http://spam' });
  add('Backend', 'Honeypot spam silently dropped (202)', spam.r?.status === 202, spam.r?.status);
  const wrongMethod = await get(api);
  add('Backend', 'GET on form endpoint → 405', wrongMethod.r?.status === 405, wrongMethod.r?.status);
  let limited = false;
  for (let i = 0; i < 12 && !limited; i++) { const x = await post({ name: 'QA flood', phone: '1', message: 'rate test' }); limited = x.r?.status === 429; }
  add('Backend', 'Rate limiting returns 429 under flood', limited);

  // 7. Auth on the client inbox
  const admin = `${apiBase}/sites/${project.slug}/admin`;
  const noAuth = await get(admin);
  add('Auth', 'Client inbox without credentials → 401', noAuth.r?.status === 401 && /Basic/.test(noAuth.r.headers.get('www-authenticate') || ''), noAuth.r?.status);
  const wrong = await get(admin, { headers: { Authorization: 'Basic ' + Buffer.from('owner:wrong-password').toString('base64') } });
  add('Auth', 'Wrong password → 401', wrong.r?.status === 401, wrong.r?.status);
  const pw = decrypt(project.adminSecret || '');
  const right = pw ? await get(admin, { headers: { Authorization: 'Basic ' + Buffer.from(`${project.adminUser}:${pw}`).toString('base64') } }) : null;
  add('Auth', 'Correct credentials → 200 and inbox shows QA message', right?.r?.status === 200 && /QA Test/.test(right?.body || ''), right?.r?.status || 'no credentials');
  const apiNoAuth = await get(`${admin}/messages.json`);
  add('Auth', 'Inbox JSON API without credentials → 401', apiNoAuth.r?.status === 401, apiNoAuth.r?.status);

  // 8. Logs
  if (db) {
    const since = new Date(t0).toISOString();
    const errs = db.find('logs', l => l.at >= since && (l.level === 'error' || (l.source === 'http' && l.meta?.status >= 500)) && JSON.stringify(l).includes(project.slug));
    add('Logs', 'No server errors (5xx / exceptions) during the test run', errs.length === 0, errs.map(e => e.msg).join(' | ').slice(0, 180) || 'clean');
  }

  const failed = checks.filter(c => !c.pass);
  return { checks, passed: checks.length - failed.length, failed: failed.length, criticalFailed: failed.filter(c => c.critical).length, ms: Date.now() - t0 };
}

export const qa = {
  async handle(task, ctx) {
    const { db, config } = ctx;
    if (task.type !== 'qa_site') return { output: `QA note for "${task.title}": ${db.count('qaRuns')} QA runs so far, ${db.count('qaRuns', r => r.criticalFailed === 0)} passed. Every site is tested on preview and again after launch.` };
    const proj = db.get('projects', task.payload.projectId);
    if (!proj) return { status: 'Blocked', reason: 'Project not found' };
    const stage = task.payload.stage || 'preview';
    const siteUrl = stage === 'production' ? proj.liveUrl : proj.previewUrl;
    const run = db.insert('qaRuns', { projectId: proj.id, stage, siteUrl, taskId: task.id });
    const res = await runChecks({ siteUrl, apiBase: ctx.baseUrl(), project: proj, stage, fetchImpl: ctx.fetch || fetch, db, qaId: run.id });
    ctx.cleanupQa?.(proj.slug);
    db.update('qaRuns', run.id, res);
    const summary = `${res.passed}/${res.checks.length} checks passed (${res.criticalFailed} critical failures) in ${(res.ms / 1000).toFixed(1)}s on ${stage}: ${siteUrl}`;
    const failedList = res.checks.filter(c => !c.pass).map(c => `✗ [${c.group}] ${c.name} — ${c.detail}`).join('\n');
    const groups = [...new Set(res.checks.map(c => c.group))].map(g => { const cs = res.checks.filter(c => c.group === g); return `${g}: ${cs.filter(c => c.pass).length}/${cs.length}`; }).join(' · ');
    const link = `/app#qa/${run.id}`;

    if (res.criticalFailed === 0) {
      db.update('projects', proj.id, stage === 'preview' ? { status: 'Ready to deploy', qaPreview: run.id } : { qaProduction: run.id });
      return {
        output: `PASS — ${summary}\n${groups}${failedList ? '\nNon-critical notes:\n' + failedList : ''}`, link, artifacts: [{ type: 'qa', id: run.id }],
        handoffs: stage === 'preview'
          ? [{ agentId: 'devops', type: 'deploy_site', title: `Launch ${proj.brief.name}: domain, hosting, handover`, description: `Project ${proj.id} passed QA (${run.id})`, priority: 'High', payload: { projectId: proj.id }, dedupeKey: `deploy:${proj.id}` }]
          : (task.payload.noHandover || proj.status === 'Live' ? [] : [{ agentId: 'devops', type: 'handover', title: `Hand over ${proj.brief.name} to the client`, description: `Production QA ${run.id} passed`, priority: 'High', payload: { projectId: proj.id }, dedupeKey: `handover:${proj.id}` }])
      };
    }
    const attempts = (proj.qaAttempts || 0) + 1;
    db.update('projects', proj.id, { qaAttempts: attempts, status: 'Fixing' });
    if (attempts >= config.qaMaxAttempts) {
      return { status: 'Blocked', reason: `QA failed ${attempts}× — needs human review. ${summary}\n${failedList}` };
    }
    return {
      output: `FAIL — ${summary}\n${failedList}\nSent back to the developer (attempt ${attempts}/${config.qaMaxAttempts}).`, link,
      handoffs: [{ agentId: 'developer', type: 'fix_site', title: `Fix QA failures: ${proj.brief.name}`, description: failedList.slice(0, 1500), priority: 'Urgent', payload: { projectId: proj.id } }]
    };
  }
};
