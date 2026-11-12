// Sardor — Sales & Proposal Strategist. Creates the public proposal page (demo,
// packages, support plans, Accept button) and the outreach: an email when the
// business has one (held for Boss approval unless released), otherwise a call /
// Telegram script for the Boss.
import { token, esc, money } from '../util.js';

export function offerEmail({ lead, proposalUrl, demoUrl, config }) {
  const pk = config.packages; const sp = config.supportPlans;
  const subject = `${lead.name}: we made you a free website demo`;
  const html = `<div style="font-family:system-ui,Arial,sans-serif;max-width:600px;color:#1f2937">
<p>Hello ${esc(lead.name)} team,</p>
<p>We noticed ${esc(lead.name)} does not have a website yet, so we built a free demo to show what it could look like:</p>
<p><a href="${esc(demoUrl)}" style="background:#6d5efc;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block">View your demo website</a></p>
<p><b>Packages</b></p><ul>${pk.map(p => `<li><b>${p.name}</b> — ${money(p.price)} one-time, ready in ${p.days} days: ${p.features.slice(0, 3).join(', ')}</li>`).join('')}</ul>
<p><b>Support plans</b> (optional): ${sp.map(s => `${s.name} ${money(s.price)}/month`).join(' · ')}</p>
<p>See full details and accept online: <a href="${esc(proposalUrl)}">${esc(proposalUrl)}</a></p>
<p>Domain and hosting setup are included — we handle the technical part.</p>
<p>Best regards,<br>${esc(config.agencyName)}</p>
<p style="font-size:12px;color:#6b7280">You received this one-time message because ${esc(lead.name)} is listed publicly without a website. Reply "no" and we will not contact you again.</p></div>`;
  const text = `Hello ${lead.name} team,\n\nWe built a free demo website for you: ${demoUrl}\n\nPackages: ${pk.map(p => `${p.name} ${money(p.price)} (${p.days} days)`).join('; ')}.\nSupport: ${sp.map(s => `${s.name} ${money(s.price)}/mo`).join('; ')}.\nDetails & accept: ${proposalUrl}\n\n${config.agencyName}`;
  return { subject, html, text };
}

export const sales = {
  async handle(task, ctx) {
    const { db, config, mailer } = ctx;
    if (task.type !== 'send_offer') return freeform(task, ctx);
    const lead = db.get('leads', task.payload.leadId);
    const mock = db.get('mockups', task.payload.mockupId);
    if (!lead || !mock) return { status: 'Blocked', reason: 'Lead or mock-up missing' };
    if (lead.optedOut) return { status: 'Blocked', reason: `${lead.name} opted out of contact.` };

    // Recommend a package from the lead profile.
    const rec = /restaurant|cafe|hairdresser|beauty|dentist|clinic|driving_school/.test(lead.category) ? 'pro' : /shop/.test(lead.category) ? 'business' : 'starter';
    const prop = db.insert('proposals', {
      token: token(), leadId: lead.id, mockupId: mock.id, recommended: rec, packages: config.packages, supportPlans: config.supportPlans,
      status: 'Draft', validUntil: new Date(Date.now() + 14 * 86400000).toISOString(), views: 0
    });
    const base = ctx.baseUrl();
    const proposalUrl = `${base}/p/${prop.token}`; const demoUrl = `${base}/demo/${mock.slug}`;
    const mail = offerEmail({ lead, proposalUrl, demoUrl, config });

    let channel, note;
    if (lead.email) {
      const sent = await mailer.send({ to: lead.email, ...mail, kind: 'client', meta: { proposalId: prop.id, leadId: lead.id, approved: !!lead.inbound /* the business asked for this demo */ } });
      if (sent.status === 'sent') { channel = 'email'; note = `Offer emailed to ${lead.email}.`; db.update('proposals', prop.id, { status: 'Sent', sentAt: new Date().toISOString(), channel }); }
      else if (sent.status === 'held') {
        channel = 'email (held)';
        db.insert('approvals', { kind: 'send_email', title: `Send offer email to ${lead.name}`, detail: `${lead.email} — ${mail.subject}`, emailId: sent.id, proposalId: prop.id, status: 'Pending', requestedBy: 'sales' });
        note = `Offer email drafted for ${lead.email} and held for Boss approval (outbound guardrail). Approve it in Approvals.`;
        db.update('proposals', prop.id, { status: 'Awaiting approval', channel });
      } else { channel = 'email (failed)'; note = `Email to ${lead.email} failed: ${sent.error || sent.status}. Use the call script below.`; }
    } else {
      channel = 'phone/telegram';
      db.update('proposals', prop.id, { status: 'Ready (manual contact)', channel });
      note = `${lead.name} has no public email. Contact by ${lead.phone ? 'phone ' + lead.phone : 'visit'}${lead.socials?.telegram ? ' or Telegram ' + lead.socials.telegram : ''}${lead.socials?.instagram ? ' / Instagram ' + lead.socials.instagram : ''}.`;
    }
    const script = `Call / message script:\n"Assalomu alaykum! I'm from ${config.agencyName}. We saw ${lead.name} has no website, so we made a free demo for you: ${demoUrl} . Prices start at ${money(config.packages[0].price)} and we handle domain and hosting. You can see everything and accept here: ${proposalUrl}"`;
    db.update('leads', lead.id, { status: 'Offer ready', proposalId: prop.id, offerChannel: channel });
    return {
      output: `${note}\nRecommended package: ${config.packages.find(p => p.id === rec).name}.\nProposal page: ${proposalUrl}\nDemo: ${demoUrl}\n\n${script}`,
      link: proposalUrl, artifacts: [{ type: 'proposal', id: prop.id }]
    };
  }
};

async function freeform(task, ctx) {
  const { db, llm, config } = ctx;
  const leads = db.all('leads'); const props = db.all('proposals');
  const funnel = { leads: leads.length, offers: props.length, sent: props.filter(p => p.status === 'Sent' || p.acceptedAt).length, accepted: props.filter(p => p.acceptedAt).length };
  const ai = llm.enabled() ? await llm.complete({ system: `You are the sales strategist of ${config.agencyName}. Be concrete and brief. Use only the data given.`, prompt: `Task: ${task.title}\n${task.description}\nFunnel data: ${JSON.stringify(funnel)}\nPackages: ${JSON.stringify(config.packages.map(p => ({ n: p.name, price: p.price })))}` }) : null;
  return {
    output: ai || `Sales review for "${task.title}":\nFunnel — leads ${funnel.leads}, offers ${funnel.offers}, sent ${funnel.sent}, accepted ${funnel.accepted} (win rate ${funnel.sent ? Math.round(100 * funnel.accepted / funnel.sent) : 0}%).\nNext actions: follow up every "Ready (manual contact)" proposal by phone within 48h; prioritise leads with score ≥ 5; offer the Care plan bundled with Business at a 10% first-month discount.`
  };
}
