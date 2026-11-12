// Rustam — DevOps & Client Success.
//  deploy_site    : domain availability (RDAP), hosting deploy (Netlify API or agency server), HTTPS -> QA production smoke test
//  handover       : delivery email to the client with live URL + inbox credentials, onboarding ticket
//  connect_domain : after Boss approves the domain spend -> attach to hosting + verify DNS
//  support_ticket : triage client tickets (resolve or escalate to the developer)
import crypto from 'node:crypto';
import { decrypt, esc, money } from '../util.js';

const NETLIFY = 'https://api.netlify.com/api/v1';
let rdapBootstrap = null;

export async function checkDomain(domain, fetchImpl = fetch) {
  if (!domain || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(domain)) return { domain, status: 'invalid' };
  const tld = domain.split('.').pop().toLowerCase();
  try {
    if (!rdapBootstrap) rdapBootstrap = await (await fetchImpl('https://data.iana.org/rdap/dns.json', { signal: AbortSignal.timeout(15000) })).json();
    const svc = rdapBootstrap.services.find(([tlds]) => tlds.includes(tld));
    if (!svc) return { domain, status: 'unknown', note: `.${tld} has no public RDAP service — check availability with the .${tld} registry${tld === 'uz' ? ' (cctld.uz)' : ''}.` };
    const r = await fetchImpl(svc[1][0].replace(/\/?$/, '/') + 'domain/' + domain, { signal: AbortSignal.timeout(15000) });
    if (r.status === 404) return { domain, status: 'available' };
    if (r.ok) { const j = await r.json(); const exp = (j.events || []).find(e => e.eventAction === 'expiration')?.eventDate; return { domain, status: 'registered', expires: exp || null }; }
    return { domain, status: 'unknown', note: `RDAP HTTP ${r.status}` };
  } catch (e) { return { domain, status: 'unknown', note: e.message }; }
}

async function netlify(path, opt = {}, fetchImpl = fetch) {
  const r = await fetchImpl(NETLIFY + path, { ...opt, signal: AbortSignal.timeout(30000), headers: { Authorization: `Bearer ${process.env.NETLIFY_TOKEN}`, ...(opt.headers || {}) } });
  const text = await r.text(); let body; try { body = JSON.parse(text); } catch { body = text; }
  if (!r.ok) throw new Error(`Netlify ${path} HTTP ${r.status}: ${String(text).slice(0, 160)}`);
  return body;
}

export async function deployNetlify(project, fetchImpl = fetch) {
  let siteId = project.netlifySiteId; let site;
  if (!siteId) {
    site = await netlify('/sites', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: `ss-${project.slug}-${crypto.randomBytes(2).toString('hex')}` }) }, fetchImpl);
    siteId = site.id;
  } else site = await netlify(`/sites/${siteId}`, {}, fetchImpl);
  const digests = {}; const byHash = {};
  for (const [p, content] of Object.entries(project.files)) { const h = crypto.createHash('sha1').update(content).digest('hex'); digests['/' + p] = h; byHash[h] = p; }
  const dep = await netlify(`/sites/${siteId}/deploys`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files: digests }) }, fetchImpl);
  for (const h of dep.required || []) {
    const p = byHash[h];
    await netlify(`/deploys/${dep.id}/files/${p}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: project.files[p] }, fetchImpl);
  }
  let state = dep.state;
  for (let i = 0; i < 30 && state !== 'ready'; i++) { await new Promise(r => setTimeout(r, 2000)); state = (await netlify(`/deploys/${dep.id}`, {}, fetchImpl)).state; if (state === 'error') throw new Error('Netlify deploy error'); }
  return { siteId, deployId: dep.id, url: (site.ssl_url || site.url || '').replace(/\/?$/, '/'), state, adminUrl: site.admin_url };
}

export const devops = {
  async handle(task, ctx) {
    const { db, config } = ctx;
    const f = ctx.fetch || fetch;
    const proj = task.payload?.projectId ? db.get('projects', task.payload.projectId) : null;

    if (task.type === 'deploy_site') {
      if (!proj?.files) return { status: 'Blocked', reason: 'Nothing built to deploy' };
      if (!config.releases.deploy) return { status: 'Blocked', reason: 'Deploys are held (RELEASE_DEPLOY=false). Release them to launch.' };
      const notes = [];
      // Domain
      let domainInfo = null;
      if (proj.brief.domain) {
        domainInfo = await checkDomain(proj.brief.domain, f);
        notes.push(`Domain ${proj.brief.domain}: ${domainInfo.status}${domainInfo.expires ? ' (expires ' + domainInfo.expires.slice(0, 10) + ')' : ''}${domainInfo.note ? ' — ' + domainInfo.note : ''}.`);
        if (domainInfo.status === 'available' || domainInfo.status === 'unknown') {
          if (!db.findOne('approvals', a => a.kind === 'buy_domain' && a.projectId === proj.id)) {
            db.insert('approvals', { kind: 'buy_domain', title: `Register domain ${proj.brief.domain} for ${proj.brief.name}`, detail: `Status: ${domainInfo.status}. Approx. cost $10–25/year, billed to the client at cost. Spending is never automatic — approve after you have registered/paid for it at your registrar, then I connect it.`, projectId: proj.id, status: 'Pending', requestedBy: 'devops' });
          }
          notes.push('Domain registration needs Boss approval (spending guardrail) — launching on the free HTTPS subdomain meanwhile.');
        } else if (domainInfo.status === 'registered') notes.push('Domain already registered — if the client owns it I will connect it once they confirm DNS access (approval created).');
        if (domainInfo.status === 'registered' && !db.findOne('approvals', a => a.kind === 'buy_domain' && a.projectId === proj.id)) {
          db.insert('approvals', { kind: 'buy_domain', title: `Connect client-owned domain ${proj.brief.domain}`, detail: 'Domain is registered. Approve if the client confirmed they own it; I will output the DNS records and verify them.', projectId: proj.id, status: 'Pending', requestedBy: 'devops' });
        }
      }
      // Hosting
      let dep;
      if (config.netlifyToken) {
        const n = await deployNetlify(proj, f);
        dep = db.insert('deployments', { projectId: proj.id, provider: 'netlify', url: n.url, siteId: n.siteId, deployId: n.deployId, state: n.state });
        db.update('projects', proj.id, { netlifySiteId: n.siteId, liveUrl: n.url, host: 'netlify' });
        notes.push(`Deployed to Netlify (${n.state}): ${n.url} — HTTPS by Let's Encrypt, CDN, _headers & _redirects applied.`);
      } else {
        const url = proj.previewUrl;
        dep = db.insert('deployments', { projectId: proj.id, provider: 'agency-server', url, state: 'ready' });
        db.update('projects', proj.id, { liveUrl: url, host: 'agency-server' });
        notes.push(`Published on the agency server: ${url} (set NETLIFY_TOKEN to deploy each client to its own Netlify site).`);
      }
      db.update('projects', proj.id, { status: 'Launching', deployedAt: new Date().toISOString(), domainInfo });
      const live = db.get('projects', proj.id).liveUrl;
      return {
        output: notes.join('\n'), link: live, artifacts: [{ type: 'deployment', id: dep.id }],
        handoffs: [{ agentId: 'qa', type: 'qa_site', title: `Post-launch smoke test: ${proj.brief.name}`, description: `Production URL ${live}`, priority: 'High', payload: { projectId: proj.id, stage: 'production' } }]
      };
    }

    if (task.type === 'handover') {
      if (!proj) return { status: 'Blocked', reason: 'Project not found' };
      const pw = decrypt(proj.adminSecret || '');
      const inbox = `${ctx.baseUrl()}/sites/${proj.slug}/admin`;
      const plan = config.supportPlans.find(s => s.id === proj.planId);
      db.update('projects', proj.id, { status: 'Live', liveAt: new Date().toISOString() });
      db.update('leads', proj.leadId, { status: 'Client — live' });
      db.insert('tickets', { projectId: proj.id, subject: 'Launch & onboarding', body: 'Site launched, credentials delivered.', category: 'Onboarding', status: 'Resolved', resolvedAt: new Date().toISOString(), source: 'system' });
      let mailNote = 'No client email on file — share the details below by phone/Telegram.';
      if (proj.clientEmail) {
        const m = await ctx.mailer.send({ to: proj.clientEmail, kind: 'client', meta: { projectId: proj.id, approved: true /* contracted delivery */ },
          subject: `🎉 ${proj.brief.name} is live!`,
          text: `Your website is live: ${proj.liveUrl}\nMessages inbox: ${inbox}\nLogin: ${proj.adminUser} / ${pw}\n${plan ? `Support plan: ${plan.name} (${money(plan.price)}/month). ` : ''}Request changes from the inbox page.\n\n${config.agencyName}`,
          html: `<h2>${esc(proj.brief.name)} is live 🎉</h2><p>Website: <a href="${esc(proj.liveUrl)}">${esc(proj.liveUrl)}</a></p><p>Your messages inbox: <a href="${esc(inbox)}">${esc(inbox)}</a><br>Login: <b>${esc(proj.adminUser)}</b> / <b>${esc(pw)}</b> (please keep it private)</p>${plan ? `<p>Support plan: ${esc(plan.name)} — ${money(plan.price)}/month.</p>` : ''}<p>Need a change? Use "Request a change" on the inbox page.</p><p>${esc(config.agencyName)}</p>` });
        mailNote = m.status === 'sent' ? `Handover email sent to ${proj.clientEmail}.` : `Handover email ${m.status}${m.error ? ': ' + m.error : ''}.`;
      }
      return { output: `${proj.brief.name} handed over. Live: ${proj.liveUrl}\nClient inbox: ${inbox} (credentials delivered privately, not logged).\n${mailNote}\nSupport: ${plan ? plan.name : 'no plan'}; onboarding ticket closed.`, link: proj.liveUrl };
    }

    if (task.type === 'connect_domain') {
      if (!proj) return { status: 'Blocked', reason: 'Project not found' };
      const d = proj.brief.domain;
      if (config.netlifyToken && proj.netlifySiteId && !proj.domainAttached) {
        await netlify(`/sites/${proj.netlifySiteId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ custom_domain: d, domain_aliases: [`www.${d}`] }) }, f);
        db.update('projects', proj.id, { domainAttached: true });
      }
      const target = proj.host === 'netlify' ? new URL(proj.liveUrl).host : new URL(ctx.baseUrl()).host;
      const records = proj.host === 'netlify' ? `A  @  75.2.60.5\nCNAME  www  ${target}` : `CNAME  www  ${target}\n(apex: ALIAS/ANAME @ ${target})`;
      let resolved = [];
      try { const r = await f(`https://dns.google/resolve?name=www.${d}&type=CNAME`, { signal: AbortSignal.timeout(10000) }); resolved = ((await r.json()).Answer || []).map(a => a.data.replace(/\.$/, '')); } catch { /* ignore */ }
      if (!resolved.includes(target)) return { status: 'Blocked', reason: `Waiting for DNS on ${d}. Set these records at the registrar, then retry this task:\n${records}\n(currently www.${d} → ${resolved.join(', ') || 'nothing'})` };
      db.update('projects', proj.id, { customDomainLive: true, liveUrl: `https://${d}/` });
      return { output: `Domain ${d} verified (www → ${target}). HTTPS certificate is issued automatically by the host.`, link: `https://${d}/`, handoffs: [{ agentId: 'qa', type: 'qa_site', title: `Smoke test on ${d}`, priority: 'Medium', payload: { projectId: proj.id, stage: 'production', noHandover: true } }] };
    }

    if (task.type === 'support_ticket') {
      const t = db.get('tickets', task.payload.ticketId);
      if (!t) return { status: 'Blocked', reason: 'Ticket not found' };
      const txt = `${t.subject} ${t.body}`.toLowerCase();
      const category = /error|bug|broken|not work|doesn.t work|ishlamay|xato|down|500/.test(txt) ? 'Bug' : /invoice|payment|pay |billing|bill |refund|to'lov|hisob-faktura/.test(txt) && !/update|change|edit|o'zgartir/.test(txt) ? 'Billing' : 'Content change';
      const p = db.get('projects', t.projectId);
      if (category === 'Bug' || category === 'Content change') {
        db.update('tickets', t.id, { category, status: 'Escalated', escalatedAt: new Date().toISOString() });
        return { output: `Ticket ${t.id} (${category}) from ${p?.brief.name}: "${t.subject}". Escalated to the developer; client told to expect it within the plan SLA.`,
          handoffs: [{ agentId: 'developer', type: category === 'Bug' ? 'fix_site' : 'freeform', title: `${category}: ${t.subject} (${p?.brief.name})`, description: t.body, priority: category === 'Bug' ? 'Urgent' : 'Medium', payload: { projectId: t.projectId, ticketId: t.id } }] };
      }
      db.update('tickets', t.id, { category, status: 'Resolved', resolvedAt: new Date().toISOString(), reply: `Billing questions: your plan is ${p?.planId || 'none'}. We will send the invoice details by email.` });
      return { output: `Ticket ${t.id} (${category}) resolved with a reply.` };
    }

    const tk = db.all('tickets');
    return { output: `Ops/support overview for "${task.title}": ${db.count('projects', p => p.status === 'Live')} sites live, ${db.count('deployments')} deployments. Tickets: ${tk.length} received, ${tk.filter(x => x.status === 'Resolved').length} resolved, ${tk.filter(x => x.status === 'Escalated').length} escalated, ${tk.filter(x => x.status === 'Open').length} open.` };
  }
};
