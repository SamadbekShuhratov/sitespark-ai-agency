// Public agency website (the "customer side"): landing page with packages, a
// "Get a free demo" request form, and a live status page /r/<token> where the
// business owner watches the AI team work: demo → offer → agreement → build → QA → live.
import { esc, html, redirect, readBody, clientIp, token, money } from './util.js';
import { prettyCategory } from './sitegen/content.js';

export const CATEGORIES = [
  ['amenity:cafe', 'Café / tea house'], ['amenity:restaurant', 'Restaurant'], ['shop:bakery', 'Bakery'],
  ['shop:hairdresser', 'Barber / hair salon'], ['shop:beauty', 'Beauty salon'], ['amenity:dentist', 'Dentist'],
  ['amenity:clinic', 'Clinic'], ['shop:car_repair', 'Car service'], ['amenity:car_wash', 'Car wash'],
  ['shop:clothes', 'Clothing shop'], ['shop:florist', 'Florist'], ['amenity:kindergarten', 'Kindergarten'],
  ['amenity:driving_school', 'Driving school'], ['office:company', 'Other services']
];
const hits = new Map();
function limited(ip) { const now = Date.now(); const a = (hits.get(ip) || []).filter(t => now - t < 3600_000); a.push(now); hits.set(ip, a); return a.length > 5; }

const shell = (title, body, extraHead = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="We design, build, test and host websites for local businesses — see your free demo first, pay only if you like it.">
<link rel="icon" href="/static/favicon.svg"><link rel="stylesheet" href="/static/landing.css">${extraHead}</head><body>${body}</body></html>`;

export const STEPS = [
  ['received', 'Request received', 'Aziza (Project Manager) assigned your request.'],
  ['demo', 'Free demo designed', 'Malika designed a demo website for your business.'],
  ['offer', 'Offer ready', 'Sardor prepared packages and prices for you.'],
  ['accepted', 'Package chosen', 'You accepted the offer.'],
  ['signed', 'Agreement signed', 'Nilufar prepared your agreement and onboarding form.'],
  ['building', 'Building & testing', 'Timur builds your site, Kamola runs 30+ quality & security tests.'],
  ['live', 'Your website is live', 'Rustam launched it with HTTPS and sent you the login to your inbox.']
];

export function leadProgress(db, lead) {
  const mock = lead.mockupId && db.get('mockups', lead.mockupId);
  const prop = lead.proposalId && db.get('proposals', lead.proposalId);
  const con = lead.contractId && db.get('contracts', lead.contractId);
  const proj = lead.projectId && db.get('projects', lead.projectId);
  const done = { received: true, demo: !!mock, offer: !!prop, accepted: !!prop?.acceptedAt, signed: con?.status === 'Signed', building: !!proj, live: proj?.status === 'Live' };
  const links = {
    demo: mock ? `/demo/${mock.slug}` : null, offer: prop ? `/p/${prop.token}` : null,
    contract: con ? (con.status === 'Signed' ? `/intake/${con.token}` : `/c/${con.token}`) : null,
    preview: proj?.previewUrl || null, live: proj?.status === 'Live' ? proj.liveUrl : null, inbox: proj?.status === 'Live' ? `/sites/${proj.slug}/admin` : null
  };
  return { done, links, mock, prop, con, proj, current: STEPS.find(([k]) => !done[k])?.[0] || 'live' };
}

export function createLandingRoutes({ db, engine, config, log }) {
  const routes = [];
  const on = (method, re, fn) => routes.push({ method, re, fn });

  on('GET', /^\/$/, (req, res) => {
    const live = db.count('projects', p => p.status === 'Live'); const demos = db.count('mockups');
    html(res, 200, shell(`${config.agencyName} — websites for local businesses`, `
<header class="nav"><div class="w"><a class="brand" href="/">⚡ SiteSpark</a><nav><a href="#how">How it works</a><a href="#pricing">Pricing</a><a href="#team">AI team</a><a class="btn sm" href="#demo">Get a free demo</a></nav></div></header>
<section class="hero"><div class="w grid">
 <div><p class="kicker">AI web agency for local businesses</p><h1>Your business deserves a website. See it before you pay.</h1>
 <p class="lead">Our team of 8 AI employees designs a free demo of <b>your</b> website, then builds, tests and hosts the real one — with a contact form, booking, HTTPS and support.</p>
 <a class="btn" href="#demo">Get my free demo</a> <a class="btn ghost" href="#how">How it works</a>
 <p class="stats"><b>${demos}</b> demos designed · <b>${live}</b> sites live</p></div>
 <form class="card" id="demo" method="post" action="/request"><h2>Get a free demo</h2>
  <input name="business" placeholder="Business name" required maxlength="80">
  <select name="category" required>${CATEGORIES.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select>
  <div class="two"><input name="city" placeholder="City" value="${esc(config.defaultCity)}" required maxlength="40"><input name="phone" placeholder="Phone" maxlength="30"></div>
  <input name="name" placeholder="Your name" required maxlength="80"><input name="email" type="email" placeholder="Email (we send your demo here)" maxlength="120">
  <input name="address" placeholder="Address (optional)" maxlength="160"><input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
  <button class="btn wide">Design my demo →</button><small>Free. No payment. You will get a live status page.</small></form>
</div></section>
<section id="how" class="w"><h2>How it works</h2><ol class="steps">${STEPS.map(([, t, d], i) => `<li><span>${i + 1}</span><b>${t}</b><p>${d}</p></li>`).join('')}</ol></section>
<section id="pricing" class="soft"><div class="w"><h2>Simple pricing</h2><div class="cards">${config.packages.map(p => `<div class="card"><h3>${esc(p.name)}</h3><p class="price">${money(p.price)}</p><small>one-time · ready in ${p.days} working days</small><ul>${p.features.map(f => `<li>${esc(f)}</li>`).join('')}</ul></div>`).join('')}</div>
<h3>Care plans (optional)</h3><div class="cards">${config.supportPlans.map(s => `<div class="card sm"><h3>${esc(s.name)} — ${money(s.price)}/mo</h3><ul>${s.features.map(f => `<li>${esc(f)}</li>`).join('')}</ul></div>`).join('')}</div>
<p class="muted">Domain registration is billed at cost, only after you approve it.</p></div></section>
<section id="team" class="w"><h2>Meet the AI team</h2><div class="team">${[['Aziza', 'Project Manager'], ['Bekzod', 'Lead Scout'], ['Malika', 'Designer & Content'], ['Sardor', 'Sales & Proposals'], ['Nilufar', 'Contracts & Onboarding'], ['Timur', 'Full-Stack Developer'], ['Kamola', 'QA & Security'], ['Rustam', 'DevOps & Support']].map(([n, r]) => `<div><span>${n[0]}</span><b>${n}</b><small>${r}</small></div>`).join('')}</div></section>
<footer><div class="w">© ${new Date().getFullYear()} ${esc(config.agencyName)} · <a href="/login">Boss login</a></div></footer>`));
  });

  on('POST', /^\/request$/, async (req, res) => {
    const b = await readBody(req, 10_000);
    if (b.website) return redirect(res, '/', 303); // honeypot
    if (limited(clientIp(req))) return html(res, 429, shell('Too many requests', '<div class="w msg"><h1>Too many requests</h1><p>Please try again in an hour.</p></div>'));
    const business = String(b.business || '').trim().slice(0, 80); const name = String(b.name || '').trim().slice(0, 80);
    const email = String(b.email || '').trim().slice(0, 120); const phone = String(b.phone || '').trim().slice(0, 30);
    const category = CATEGORIES.some(([v]) => v === b.category) ? b.category : 'office:company';
    if (business.length < 2 || name.length < 2 || (!email && !phone) || (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)))
      return html(res, 400, shell('Check your details', '<div class="w msg"><h1>Please check your details</h1><p>Business name, your name and an email or phone are required.</p><a class="btn" href="/#demo">Back</a></div>'));
    const lead = db.insert('leads', {
      name: business, nameLatin: '', category, categoryLabel: prettyCategory(category), phone, email, address: String(b.address || '').slice(0, 160),
      city: String(b.city || config.defaultCity).trim().slice(0, 40), hours: '', socials: {}, contactName: name,
      source: 'Website request', sourceId: `inbound/${Date.now()}`, sourceUrl: '', score: 10, status: 'New', inbound: true, requestToken: token()
    });
    engine.assign({ agentId: 'designer', type: 'build_mockup', title: `Demo website for ${business} (website request)`, description: `${name} requested a free demo via the agency website. Lead ${lead.id}.`, priority: 'High', assignedBy: 'Aziza (PM) — website request', payload: { leadId: lead.id }, dedupeKey: `mockup:${lead.id}` });
    log.info('landing', `Inbound demo request ${lead.id}`, { category });
    redirect(res, `/r/${lead.requestToken}`, 303);
  });

  on('GET', /^\/r\/([\w-]{10,})$/, (req, res, [t]) => {
    const lead = db.findOne('leads', l => l.requestToken === t);
    if (!lead) return html(res, 404, shell('Not found', '<div class="w msg"><h1>Request not found</h1></div>'));
    const { done, links, current } = leadProgress(db, lead);
    const action = links.live ? `<a class="btn" href="${esc(links.live)}" target="_blank" rel="noopener">Open my website ↗</a> <a class="btn ghost" href="${links.inbox}" target="_blank" rel="noopener">My messages inbox</a>`
      : links.contract && !done.signed ? `<a class="btn" href="${links.contract}">Sign the agreement →</a>`
      : links.contract ? `<a class="btn" href="${links.contract}">Fill in / view onboarding form →</a>`
      : links.offer && !done.accepted ? `<a class="btn" href="${links.offer}">See prices &amp; choose a package →</a>`
      : links.demo ? `<a class="btn" href="${links.demo}" target="_blank" rel="noopener">Open my demo ↗</a>` : '';
    const waiting = !links.live && !(links.offer && !done.accepted) && !(links.contract && !done.signed);
    html(res, 200, shell(`${lead.name} — status`, `<header class="nav"><div class="w"><a class="brand" href="/">⚡ SiteSpark</a></div></header>
<div class="w msg"><p class="kicker">Request ${lead.id} · ${esc(lead.contactName || '')}</p><h1>${esc(lead.name)}</h1>
<ol class="track">${STEPS.map(([k, title, d]) => `<li class="${done[k] ? 'done' : k === current ? 'now' : ''}"><b>${title}</b><p>${d}</p>${k === 'demo' && links.demo ? `<a href="${links.demo}" target="_blank" rel="noopener">View demo ↗</a>` : ''}${k === 'offer' && links.offer ? `<a href="${links.offer}">View offer</a>` : ''}${k === 'building' && links.preview && !done.live ? `<a href="${esc(links.preview)}" target="_blank" rel="noopener">Preview ↗</a>` : ''}</li>`).join('')}</ol>
<p>${action}</p>${waiting ? '<p class="muted">The AI team is working — this page refreshes automatically.</p>' : ''}
${links.demo && !links.live ? `<iframe class="demo" src="${links.demo}" title="Your demo"></iframe>` : ''}</div>`, waiting ? '<meta http-equiv="refresh" content="4">' : ''));
  });
  return routes;
}
