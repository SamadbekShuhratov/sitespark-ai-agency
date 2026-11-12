// Client-facing routes: demo mock-ups, proposal (accept/decline), e-sign contract,
// onboarding intake form, hosted client sites, the client-site backend API and the
// password-protected client inbox. Everything a business touches lives here.
import crypto from 'node:crypto';
import { esc, html, json, redirect, send, readBody, clientIp, money, verifyPassword, SECURITY_HEADERS } from './util.js';

const rate = new Map(); // `${slug}|${ip}` -> [timestamps]
export function resetSiteRate(slug) { for (const k of rate.keys()) if (k.startsWith(slug + '|')) rate.delete(k); }
function limited(key, max = 8, windowMs = 10 * 60_000) {
  const now = Date.now(); const arr = (rate.get(key) || []).filter(t => now - t < windowMs); arr.push(now); rate.set(key, arr); return arr.length > max;
}

const page = (title, body, { wide = false } = {}) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<meta name="robots" content="noindex"><link rel="stylesheet" href="/static/public.css"></head><body><div class="pwrap${wide ? ' wide' : ''}">${body}</div></body></html>`;

export function createPublicRoutes({ db, engine, config, log, mailer, baseUrl }) {
  const routes = [];
  const on = (method, re, fn) => routes.push({ method, re, fn });

  // ---- Demo mock-up ----
  on('GET', /^\/demo\/([a-z0-9-]+)\/?$/, (req, res, [slug]) => {
    const m = db.findOne('mockups', x => x.slug === slug);
    if (!m) return html(res, 404, page('Not found', '<h1>Demo not found</h1>'));
    db.update('leads', m.leadId, (l) => ({ demoViews: (l.demoViews || 0) + 1 }));
    const prop = db.findOne('proposals', p => p.mockupId === m.id);
    const out = prop ? m.html.replace(/(<div class="ribbon">[^]*?SiteSpark)(<\/div>)/, `$1 — <a href="/p/${prop.token}">see prices &amp; launch it</a>$2`) : m.html;
    html(res, 200, out, { 'X-Robots-Tag': 'noindex', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; frame-src https://www.openstreetmap.org; frame-ancestors 'self'" , 'X-Frame-Options': 'SAMEORIGIN' });
  });

  // ---- Proposal ----
  const findProp = (t) => db.findOne('proposals', p => p.token === t);
  on('GET', /^\/p\/([\w-]{10,})$/, (req, res, [t]) => {
    const p = findProp(t); if (!p) return html(res, 404, page('Not found', '<h1>Proposal not found</h1>'));
    const lead = db.get('leads', p.leadId); const mock = db.get('mockups', p.mockupId);
    db.update('proposals', p.id, { views: (p.views || 0) + 1, firstViewedAt: p.firstViewedAt || new Date().toISOString() });
    if (p.acceptedAt) {
      const c = db.findOne('contracts', c => c.proposalId === p.id);
      if (c) return redirect(res, c.status === 'Signed' ? `/intake/${c.token}` : `/c/${c.token}`);
      return html(res, 200, page('Thank you', `<h1>Thank you, ${esc(p.acceptedBy)}!</h1><p>Your agreement is being prepared…</p><script>setTimeout(()=>location.reload(),2500)</script>`));
    }
    if (p.declinedAt) return html(res, 200, page('Proposal', `<h1>${esc(lead.name)}</h1><p>You declined this offer. We will not contact you again. Thank you!</p>`));
    const pk = p.packages.map(x => `<label class="opt"><input type="radio" name="package" value="${x.id}" ${x.id === p.recommended ? 'checked' : ''}><b>${esc(x.name)}${x.id === p.recommended ? ' <span class="tag">recommended</span>' : ''}</b><span class="price">${money(x.price)}</span><small>Ready in ${x.days} working days</small><ul>${x.features.map(f => `<li>${esc(f)}</li>`).join('')}</ul></label>`).join('');
    const sp = `<label class="opt sm"><input type="radio" name="plan" value="" checked><b>No plan</b><span class="price">$0</span></label>` + p.supportPlans.map(x => `<label class="opt sm"><input type="radio" name="plan" value="${x.id}"><b>${esc(x.name)}</b><span class="price">${money(x.price)}/mo</span><ul>${x.features.map(f => `<li>${esc(f)}</li>`).join('')}</ul></label>`).join('');
    html(res, 200, page(`Proposal for ${lead.name}`, `<p class="kicker">${esc(config.agencyName)} · proposal ${p.id}</p><h1>A website for ${esc(lead.name)}</h1>
<p>We prepared a free demo for you: <a href="/demo/${mock.slug}" target="_blank" rel="noopener">open the demo website ↗</a>. Choose a package below — domain, hosting, HTTPS and security setup are included.</p>
<iframe class="demo" src="/demo/${mock.slug}" title="Demo website"></iframe>
<form method="post" action="/p/${t}/accept"><h2>1. Package</h2><div class="opts">${pk}</div><h2>2. Support plan (optional)</h2><div class="opts">${sp}</div>
<h2>3. Your details</h2><div class="grid2"><input name="name" placeholder="Your full name" required maxlength="80"><input name="email" type="email" placeholder="Email" required maxlength="120"><input name="phone" placeholder="Phone" maxlength="30"></div>
<p><button class="btn">Accept &amp; continue to agreement</button></p></form>
<form method="post" action="/p/${t}/decline"><button class="link">No thanks, don't contact me again</button></form>
<p class="muted">Offer valid until ${new Date(p.validUntil).toDateString()}.</p>`, { wide: true }));
  });
  on('POST', /^\/p\/([\w-]{10,})\/accept$/, async (req, res, [t]) => {
    const p = findProp(t); if (!p) return html(res, 404, page('Not found', '<h1>Not found</h1>'));
    const b = await readBody(req);
    const name = String(b.name || '').trim().slice(0, 80); const email = String(b.email || '').trim().slice(0, 120);
    if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return html(res, 400, page('Missing details', `<h1>Please enter your name and a valid email</h1><p><a href="/p/${t}">Back</a></p>`));
    if (!p.acceptedAt) {
      const pkg = p.packages.find(x => x.id === b.package) || p.packages[0];
      const plan = p.supportPlans.find(x => x.id === b.plan) || null;
      db.update('proposals', p.id, { status: 'Accepted', acceptedAt: new Date().toISOString(), acceptedPackage: pkg.id, acceptedPlan: plan?.id || null, acceptedBy: name, clientEmail: email, clientPhone: String(b.phone || '').slice(0, 30) });
      db.update('leads', p.leadId, { status: 'Accepted', email: db.get('leads', p.leadId).email || email });
      engine.assign({ agentId: 'contracts', type: 'prepare_contract', title: `Agreement for ${db.get('leads', p.leadId).name} (${pkg.name})`, description: `Client ${name} <${email}> accepted proposal ${p.id}: ${pkg.name} ${money(pkg.price)}${plan ? ' + ' + plan.name : ''}`, priority: 'Urgent', assignedBy: 'Aziza (PM) — client accepted', payload: { proposalId: p.id }, dedupeKey: `contract:${p.id}` });
      log.info('public', `Proposal ${p.id} accepted`, { pkg: pkg.id });
    }
    redirect(res, `/p/${t}`, 303);
  });
  on('POST', /^\/p\/([\w-]{10,})\/decline$/, (req, res, [t]) => {
    const p = findProp(t); if (!p) return html(res, 404, page('Not found', '<h1>Not found</h1>'));
    db.update('proposals', p.id, { status: 'Declined', declinedAt: new Date().toISOString() });
    db.update('leads', p.leadId, { status: 'Declined', optedOut: true });
    redirect(res, `/p/${t}`, 303);
  });

  // ---- Contract e-sign ----
  const findC = (t) => db.findOne('contracts', c => c.token === t);
  on('GET', /^\/c\/([\w-]{10,})$/, (req, res, [t]) => {
    const c = findC(t); if (!c) return html(res, 404, page('Not found', '<h1>Agreement not found</h1>'));
    if (c.status === 'Signed') return redirect(res, `/intake/${t}`);
    html(res, 200, page('Service agreement', `<p class="kicker">${esc(config.agencyName)} · agreement ${c.id}</p><h1>Service agreement</h1><pre class="contract">${esc(c.text)}</pre>
<form method="post" action="/c/${t}/sign"><label><input type="checkbox" name="agree" value="yes" required> I have read and agree to this agreement</label>
<input name="name" placeholder="Type your full name as signature" required maxlength="80"><button class="btn">Sign electronically</button></form>`, { wide: true }));
  });
  on('POST', /^\/c\/([\w-]{10,})\/sign$/, async (req, res, [t]) => {
    const c = findC(t); if (!c) return html(res, 404, page('Not found', '<h1>Not found</h1>'));
    const b = await readBody(req);
    if (b.agree !== 'yes' || String(b.name || '').trim().length < 3) return html(res, 400, page('Signature required', `<h1>Please tick the box and type your full name</h1><a href="/c/${t}">Back</a>`));
    if (c.status !== 'Signed') {
      db.update('contracts', c.id, { status: 'Signed', signedName: String(b.name).trim().slice(0, 80), signedAt: new Date().toISOString(), signedIp: clientIp(req), signedUaHash: crypto.createHash('sha256').update(req.headers['user-agent'] || '').digest('hex').slice(0, 16), textHash: crypto.createHash('sha256').update(c.text).digest('hex') });
      db.update('leads', c.leadId, { status: 'Signed' });
      log.info('public', `Contract ${c.id} signed`);
    }
    redirect(res, `/intake/${t}`, 303);
  });

  // ---- Intake form ----
  on('GET', /^\/intake\/([\w-]{10,})$/, (req, res, [t]) => {
    const c = findC(t); if (!c || c.status !== 'Signed') return redirect(res, c ? `/c/${t}` : '/');
    const lead = db.get('leads', c.leadId);
    if (c.intake) { const p = db.findOne('projects', p => p.contractId === c.id); return html(res, 200, page('Thank you', `<h1>Thank you! 🎉</h1><p>We received everything. Your website is being built${p ? ` — target date <b>${p.due}</b>` : ''}. We will email you when it is live.</p>${lead.requestToken ? `<p><a href="/r/${lead.requestToken}">Track progress →</a></p>` : ''}${p?.liveUrl && p.status === 'Live' ? `<p>It's live: <a href="${esc(p.liveUrl)}">${esc(p.liveUrl)}</a></p>` : ''}`)); }
    const f = (n, label, v = '', type = 'text') => `<label>${label}<input name="${n}" type="${type}" value="${esc(v)}" maxlength="300"></label>`;
    html(res, 200, page('Onboarding', `<p class="kicker">Signed by ${esc(c.signedName)} · ${new Date(c.signedAt).toLocaleString()}</p><h1>Tell us about ${esc(lead.name)}</h1><p>This is everything we need to build your site (${c.timelineDays} working days from now).</p>
<form method="post" action="/intake/${t}" class="stack">${f('businessName', 'Business name', lead.name)}${f('tagline', 'Short slogan (one line)')}<label>About your business<textarea name="about" rows="4" maxlength="2000"></textarea></label>
<label>Services &amp; prices — one per line, e.g. "Haircut — 50 000 so'm"<textarea name="services" rows="5" maxlength="3000"></textarea></label>
${f('phone', 'Phone shown on site', lead.phone)}${f('email', 'Email for form messages', '', 'email')}${f('address', 'Address', lead.address)}${f('hours', 'Opening hours', lead.hours)}
${f('domain', 'Wanted domain (e.g. mybusiness.uz) — leave empty for a free subdomain')}${f('color', 'Brand colour (hex, optional)', '', 'text')}
<label>Main language<select name="lang"><option value="uz">O'zbek</option><option value="ru">Русский</option><option value="en">English</option></select></label>
<button class="btn">Submit &amp; start building</button></form>`, { wide: true }));
  });
  on('POST', /^\/intake\/([\w-]{10,})$/, async (req, res, [t]) => {
    const c = findC(t); if (!c || c.status !== 'Signed') return html(res, 400, page('Not signed', '<h1>Please sign the agreement first</h1>'));
    const b = await readBody(req);
    const clean = Object.fromEntries(['businessName', 'tagline', 'about', 'services', 'phone', 'email', 'address', 'hours', 'domain', 'color', 'lang'].map(k => [k, String(b[k] || '').trim().slice(0, k === 'services' || k === 'about' ? 3000 : 300)]));
    if (!c.intake) {
      db.update('contracts', c.id, { intake: clean, intakeAt: new Date().toISOString() });
      engine.assign({ agentId: 'contracts', type: 'kickoff', title: `Kick-off: ${clean.businessName || 'client'} project`, description: `Onboarding form received for contract ${c.id}`, priority: 'High', assignedBy: 'Aziza (PM) — client onboarding', payload: { contractId: c.id }, dedupeKey: `kickoff:${c.id}` });
    }
    redirect(res, `/intake/${t}`, 303);
  });

  // ---- Client site backend API ----
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
  on('OPTIONS', /^\/api\/sites\/([a-z0-9-]+)\/contact$/, (req, res) => send(res, 204, '', cors));
  on('*', /^\/api\/sites\/([a-z0-9-]+)\/contact$/, async (req, res, [slug]) => {
    if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' }, { ...cors, Allow: 'POST, OPTIONS' });
    const proj = db.findOne('projects', p => p.slug === slug && p.files);
    if (!proj) return json(res, 404, { error: 'Unknown site' }, cors);
    if (limited(`${slug}|${clientIp(req)}`)) return json(res, 429, { error: 'Too many messages, please try again later or call us.' }, { ...cors, 'Retry-After': '600' });
    let b; try { b = await readBody(req, 20_000); } catch (e) { return json(res, e.status || 400, { error: e.message }, cors); }
    if (b.website) return json(res, 202, { ok: true }, cors); // honeypot: pretend success, drop
    const name = String(b.name || '').trim(); const phone = String(b.phone || '').trim(); const email = String(b.email || '').trim(); const message = String(b.message || '').trim();
    const errors = [];
    if (name.length < 2 || name.length > 80) errors.push('name');
    if (!phone && !email) errors.push('phone or email');
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errors.push('email');
    if (message.length > 2000 || (b.kind !== 'booking' && message.length < 1)) errors.push('message');
    if (errors.length) return json(res, 400, { error: `Please check: ${errors.join(', ')}` }, cors);
    const qa = req.headers['x-qa-run'] || null;
    const msg = db.insert('messages', { projectId: proj.id, slug, kind: b.kind === 'booking' ? 'booking' : 'contact', name: name.slice(0, 80), phone: phone.slice(0, 30), email: email.slice(0, 120), message: message.slice(0, 2000), date: String(b.date || '').slice(0, 20), service: String(b.service || '').slice(0, 80), page: String(b.page || '').slice(0, 100), qaRun: qa });
    if (!qa && proj.clientEmail) mailer.send({ to: proj.clientEmail, kind: 'notification', subject: `New ${msg.kind} from your website: ${name}`, text: `${name}\n${phone} ${email}\n\n${message}\n\nInbox: ${baseUrl()}/sites/${slug}/admin`, meta: { projectId: proj.id } }).catch(() => {});
    json(res, 201, { ok: true, id: msg.id }, cors);
  });

  // ---- Client inbox (HTTP Basic auth) ----
  function adminAuth(req, proj) {
    const h = req.headers.authorization || '';
    if (!h.startsWith('Basic ')) return false;
    const [u, ...rest] = Buffer.from(h.slice(6), 'base64').toString().split(':');
    return u === proj.adminUser && verifyPassword(rest.join(':'), proj.adminHash);
  }
  const deny = (res) => html(res, 401, page('Login required', '<h1>401 — login required</h1>'), { 'WWW-Authenticate': 'Basic realm="Site inbox", charset="UTF-8"' });
  on('GET', /^\/sites\/([a-z0-9-]+)\/admin\/?$/, (req, res, [slug]) => {
    const proj = db.findOne('projects', p => p.slug === slug && p.adminHash); if (!proj) return html(res, 404, page('Not found', '<h1>Not found</h1>'));
    if (!adminAuth(req, proj)) return deny(res);
    const msgs = db.find('messages', m => m.projectId === proj.id).reverse();
    const tickets = db.find('tickets', t => t.projectId === proj.id && t.source === 'client').reverse();
    html(res, 200, page(`${proj.brief.name} — inbox`, `<p class="kicker">Client inbox · ${esc(proj.liveUrl || proj.previewUrl || '')}</p><h1>${esc(proj.brief.name)} — messages (${msgs.length})</h1>
<table class="tbl"><tr><th>When</th><th>Type</th><th>Name</th><th>Contact</th><th>Message</th></tr>${msgs.map(m => `<tr><td>${new Date(m.createdAt).toLocaleString()}</td><td>${m.kind}${m.date ? ' ' + esc(m.date) : ''}</td><td>${esc(m.name)}</td><td>${esc(m.phone)} ${esc(m.email)}</td><td>${esc(m.message)}${m.service ? ' · ' + esc(m.service) : ''}</td></tr>`).join('') || '<tr><td colspan="5">No messages yet.</td></tr>'}</table>
<h2>Request a change / support</h2><form method="post" action="/sites/${slug}/admin/ticket" class="stack"><input name="subject" placeholder="Subject" required maxlength="120"><textarea name="body" rows="4" placeholder="What should we change or fix?" required maxlength="3000"></textarea><button class="btn">Send to support</button></form>
${tickets.length ? `<h2>Your tickets</h2><ul>${tickets.map(t => `<li>${t.id} ${esc(t.subject)} — <b>${t.status}</b></li>`).join('')}</ul>` : ''}`, { wide: true }), { 'Cache-Control': 'no-store' });
  });
  on('GET', /^\/sites\/([a-z0-9-]+)\/admin\/messages\.json$/, (req, res, [slug]) => {
    const proj = db.findOne('projects', p => p.slug === slug && p.adminHash); if (!proj) return json(res, 404, { error: 'not found' });
    if (!adminAuth(req, proj)) return json(res, 401, { error: 'unauthorized' }, { 'WWW-Authenticate': 'Basic realm="Site inbox"' });
    json(res, 200, db.find('messages', m => m.projectId === proj.id && !m.qaRun));
  });
  on('POST', /^\/sites\/([a-z0-9-]+)\/admin\/ticket$/, async (req, res, [slug]) => {
    const proj = db.findOne('projects', p => p.slug === slug && p.adminHash); if (!proj) return json(res, 404, { error: 'not found' });
    if (!adminAuth(req, proj)) return deny(res);
    const b = await readBody(req);
    const t = db.insert('tickets', { projectId: proj.id, subject: String(b.subject || 'Support request').slice(0, 120), body: String(b.body || '').slice(0, 3000), status: 'Open', source: 'client' });
    engine.assign({ agentId: 'devops', type: 'support_ticket', title: `Support ticket ${t.id}: ${t.subject}`, description: `${proj.brief.name}: ${t.body.slice(0, 300)}`, priority: 'High', assignedBy: 'Aziza (PM) — client ticket', payload: { ticketId: t.id } });
    redirect(res, `/sites/${slug}/admin`, 303);
  });

  // ---- Hosted client sites ----
  const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', txt: 'text/plain; charset=utf-8', xml: 'application/xml; charset=utf-8' };
  on('GET', /^\/sites\/([a-z0-9-]+)(\/.*)?$/, (req, res, [slug, rest]) => {
    const proj = db.findOne('projects', p => p.slug === slug && p.files);
    if (!proj) return html(res, 404, page('Not found', '<h1>Site not found</h1>'));
    if (!rest) return redirect(res, `/sites/${slug}/`, 301);
    if (rest === '/index.html' || rest === '/home') return redirect(res, `/sites/${slug}/`, 301);
    let file = decodeURIComponent(rest.slice(1)) || 'index.html';
    if (file.includes('..') || file.startsWith('_')) file = '__nope__';
    if (!proj.files[file] && proj.files[file + '.html']) file += '.html';
    const https = (req.headers['x-forwarded-proto'] || '').startsWith('https');
    const headers = { ...SECURITY_HEADERS, 'Content-Security-Policy': proj.csp, ...(https ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}) };
    if (!proj.files[file]) return send(res, 404, proj.files['404.html'], { ...headers, 'Content-Type': TYPES.html });
    send(res, 200, proj.files[file], { ...headers, 'Content-Type': TYPES[file.split('.').pop()] || 'application/octet-stream', 'Cache-Control': file.startsWith('assets/') ? 'public, max-age=300' : 'no-cache' });
  });

  return routes;
}
