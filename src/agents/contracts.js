// Nilufar — Contracts & Onboarding Manager.
//  prepare_contract : after the client accepts a proposal -> service agreement + e-sign link
//  kickoff          : after signature + intake form -> project, timeline, hand-off to the developer
import { token, money, dayKey, slugify } from '../util.js';

export function contractText({ lead, pkg, plan, config, timelineDays, clientName }) {
  const total = pkg.price;
  return `WEBSITE DEVELOPMENT SERVICE AGREEMENT

Parties: ${config.agencyName} ("Agency") and ${lead.name}${clientName ? ', represented by ' + clientName : ''} ("Client").

1. Scope. The Agency will design, build, test and launch a website on the "${pkg.name}" package: ${pkg.features.join('; ')}.
2. Price. ${money(total)} one-time. 50% is due on signature, 50% on launch. Domain registration is billed at cost and only after the Client approves the domain.
3. Timeline. Delivery within ${timelineDays} working days after the Client submits the onboarding form with texts, photos and contact details.
4. Revisions. Two rounds of revisions are included before launch.
5. Support. ${plan ? `"${plan.name}" support plan at ${money(plan.price)}/month: ${plan.features.join('; ')}. Cancel any time with 30 days notice.` : 'No monthly support plan selected; support is available on request.'}
6. Ownership. After full payment the Client owns the website content and domain. The Agency may show the site in its portfolio.
7. Hosting & security. The Agency configures HTTPS, security headers, backups and a protected inbox for form messages.
8. Data. Form submissions belong to the Client and are only processed to deliver them to the Client.
9. Termination. Either party may terminate in writing; work completed to date is payable.

Signed electronically. The signature records the signer's typed full name, date/time and IP address.`;
}

export const contracts = {
  async handle(task, ctx) {
    const { db, config } = ctx;
    if (task.type === 'prepare_contract') {
      const prop = db.get('proposals', task.payload.proposalId);
      const lead = prop && db.get('leads', prop.leadId);
      if (!prop || !lead) return { status: 'Blocked', reason: 'Proposal or lead missing' };
      const pkg = config.packages.find(p => p.id === prop.acceptedPackage) || config.packages[0];
      const plan = config.supportPlans.find(s => s.id === prop.acceptedPlan) || null;
      const existing = db.findOne('contracts', c => c.proposalId === prop.id);
      const c = existing || db.insert('contracts', {
        token: token(), proposalId: prop.id, leadId: lead.id, packageId: pkg.id, planId: plan?.id || null, price: pkg.price, monthly: plan?.price || 0,
        timelineDays: pkg.days, text: contractText({ lead, pkg, plan, config, timelineDays: pkg.days, clientName: prop.acceptedBy }), status: 'Awaiting signature'
      });
      db.update('leads', lead.id, { status: 'Contract sent', contractId: c.id });
      const url = `${ctx.baseUrl()}/c/${c.token}`;
      if (prop.clientEmail) {
        await ctx.mailer.send({ to: prop.clientEmail, kind: 'client', meta: { contractId: c.id, approved: true /* client asked for it by accepting */ },
          subject: `Your ${config.agencyName} agreement — please sign`, text: `Thank you for choosing ${pkg.name}! Review and sign here: ${url}\nAfter signing you will get a short form for your texts and photos.`,
          html: `<p>Thank you for choosing <b>${pkg.name}</b>!</p><p><a href="${url}">Review and sign your agreement</a></p><p>After signing you will get a short form for your texts, photos and domain wishes.</p>` });
      }
      return { output: `Agreement prepared for ${lead.name}: ${pkg.name} ${money(pkg.price)}${plan ? ` + ${plan.name} ${money(plan.price)}/mo` : ''}, ${pkg.days} days. Sign link: ${url}`, link: url, artifacts: [{ type: 'contract', id: c.id }] };
    }

    if (task.type === 'kickoff') {
      const c = db.get('contracts', task.payload.contractId);
      if (!c || c.status !== 'Signed' || !c.intake) return { status: 'Blocked', reason: 'Waiting for signature and onboarding form' };
      const lead = db.get('leads', c.leadId);
      const pkg = config.packages.find(p => p.id === c.packageId);
      const i = c.intake;
      let slug = slugify(i.domain?.split('.')[0] || lead.nameLatin || lead.name);
      if (db.findOne('projects', p => p.slug === slug)) slug = `${slug}-${c.id.toLowerCase()}`;
      const due = dayKey(Date.now() + pkg.days * 86400000 * 7 / 5);
      const services = String(i.services || '').split(/\n+/).map(s => s.trim()).filter(Boolean).map(line => {
        const [name, ...rest] = line.split(/\s*[—–\-|:]\s*/); const price = rest.find(r => /\d/.test(r)) || ''; return { name, description: rest.filter(r => r !== price).join(' — '), price };
      });
      const proj = db.findOne('projects', p => p.contractId === c.id) || db.insert('projects', {
        contractId: c.id, leadId: lead.id, slug, packageId: pkg.id, pages: pkg.pages, planId: c.planId, status: 'Building', due, qaAttempts: 0,
        clientEmail: i.email || lead.email || '', clientName: c.signedName,
        brief: {
          name: i.businessName || lead.name, category: lead.category, city: lead.city, lat: lead.lat, lon: lead.lon,
          phone: i.phone || lead.phone, email: i.email || lead.email, address: i.address || lead.address, hours: i.hours || lead.hours,
          tagline: i.tagline || '', about: i.about || '', services, accent: /^#[0-9a-f]{6}$/i.test(i.color || '') ? i.color : '', domain: (i.domain || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, ''),
          lang: i.lang || 'en'
        }
      });
      db.update('leads', lead.id, { status: 'In production', projectId: proj.id });
      return {
        output: `Kick-off for ${proj.brief.name}: package ${pkg.name}, ${pkg.pages.length} page(s) [${pkg.pages.join(', ')}], target delivery ${due}. Domain wish: ${proj.brief.domain || 'none (use free subdomain)'}. Brief handed to the developer.`,
        link: `/app#pipeline`, artifacts: [{ type: 'project', id: proj.id }],
        handoffs: [{ agentId: 'developer', type: 'build_site', title: `Build website for ${proj.brief.name}`, description: `Project ${proj.id}, ${pkg.name}, due ${due}`, priority: 'High', deadline: due, payload: { projectId: proj.id }, dedupeKey: `build:${proj.id}` }]
      };
    }

    // freeform: summarise contracts
    const all = db.all('contracts');
    return { output: `Contracts overview: ${all.length} total, ${all.filter(c => c.status === 'Signed').length} signed (${money(all.filter(c => c.status === 'Signed').reduce((s, c) => s + c.price, 0))} signed revenue), ${all.filter(c => c.status === 'Awaiting signature').length} awaiting signature, ${all.filter(c => c.status === 'Signed' && !c.intake).length} waiting for onboarding form.\nRequest handled: ${task.title}.` };
  }
};
