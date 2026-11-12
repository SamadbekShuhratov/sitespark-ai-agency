// Malika — Brand Designer & Content Writer.
//  build_mockup : personalised one-page demo website for a lead -> hands off to Sales
//  write_posts / freeform : the agency's own marketing posts (LinkedIn, Instagram, Telegram, Facebook)
import { slugify } from '../util.js';
import { renderMockup } from '../sitegen/index.js';
import { profileFor } from '../sitegen/content.js';

const PLATFORMS = ['linkedin', 'instagram', 'telegram', 'facebook', 'x', 'twitter', 'tiktok'];

export function parsePostRequest(text) {
  const t = String(text || '').toLowerCase();
  const n = Number((t.match(/\b(\d{1,2})\b/) || [])[1]) || (/(posts|postlar)/.test(t) ? 3 : 1);
  // "2 LinkedIn posts and 1 Instagram post" -> per-platform counts
  const pairs = [...t.matchAll(/(\d{1,2})\s+(linkedin|instagram|telegram|facebook|x|twitter|tiktok)\b/g)];
  if (pairs.length > 1) {
    const plan = pairs.flatMap(([, k, p]) => Array(Number(k)).fill(p === 'twitter' ? 'x' : p)).slice(0, 10);
    return { count: plan.length, platforms: plan, plan, topic: (t.match(/about (.+?)(?:,|\.|due|$)/) || [])[1]?.trim() || 'our website service for local businesses' };
  }
  const platforms = PLATFORMS.filter(p => t.includes(p)).map(p => (p === 'twitter' ? 'x' : p));
  const topic = (t.match(/about (.+?)(?:,|\.|due|$)/) || [])[1]?.trim() || 'our website service for local businesses';
  return { count: Math.min(n, 10), platforms: platforms.length ? platforms : ['linkedin'], topic };
}

const ANGLES = [
  (topic, ctx) => ({ title: 'Your customers are searching — can they find you?', body: `Most people check a business online before they visit. If you have no website, they find your competitor instead.\n\nAt ${ctx.agency} we build a free demo site for your business first — you only pay if you like it. Topic: ${topic}.\n\nStarter sites from ${ctx.from}. Live in ${ctx.days} days.` }),
  (topic, ctx) => ({ title: 'From zero to online in a week', body: `This week our AI team found ${ctx.leads} local businesses with no website, designed ${ctx.mockups} demo sites and launched ${ctx.live} live sites.\n\nHow it works: 1) we design a free demo 2) you pick a package 3) we build, test and host it.\n\n#smallbusiness #webdesign #${ctx.city.toLowerCase()}` }),
  (topic, ctx) => ({ title: 'What a small-business website should do', body: `✅ Show your phone, address and hours\n✅ Work perfectly on mobile\n✅ Let customers message or book you\n✅ Appear on Google\n\nEvery ${ctx.agency} site includes a contact inbox, HTTPS and security checks. ${topic}.` }),
  (topic, ctx) => ({ title: 'Case study: a demo in 10 minutes', body: `We picked a ${ctx.sample} with no website, generated a personalised demo, and sent the owner a link with clear prices. No cold sales talk — just a site they can see.\n\nWant one for your business? Message us. (${topic})` }),
  (topic, ctx) => ({ title: 'Support that stays after launch', body: `A website is not "set and forget". Our care plans (from ${ctx.care}/month) cover hosting, SSL, backups and monthly edits, with a ticket desk answered by our support team. ${topic}.` })
];

export const designer = {
  async handle(task, ctx) {
    const { db, config, llm } = ctx;
    if (task.type === 'build_mockup') {
      const lead = db.get('leads', task.payload.leadId);
      if (!lead) return { status: 'Blocked', reason: `Lead ${task.payload.leadId} not found` };
      let copy = null;
      if (llm.enabled()) {
        copy = await llm.json({ system: 'You write short, warm website copy for small local businesses. Reply with JSON only.',
          prompt: `Business: ${lead.name}\nCategory: ${lead.categoryLabel}\nCity: ${lead.city}\nAddress: ${lead.address}\nReturn {"tagline": "<max 12 words>", "about": "<2 sentences, do not invent facts like years or awards>", "services": [["Name","one sentence"], x3]}` });
        if (!copy?.services || !Array.isArray(copy.services)) copy = null;
      }
      let slug = slugify(lead.nameLatin || lead.name); if (db.findOne('mockups', m => m.slug === slug)) slug = `${slug}-${lead.id.toLowerCase()}`;
      const mock = db.insert('mockups', { leadId: lead.id, slug, palette: profileFor(lead.category).palette, html: renderMockup(lead, { copy }), copy, version: 1 });
      db.update('leads', lead.id, { status: 'Mock-up ready', mockupId: mock.id });
      const url = `${ctx.baseUrl()}/demo/${slug}`;
      return {
        output: `Demo website for ${lead.name} is ready: ${url}\nPalette ${mock.palette.join(', ')}; sections: hero, services, about, contact/map.${copy ? ' Copy written with LLM.' : ' Copy from category template.'}`,
        link: url, artifacts: [{ type: 'mockup', id: mock.id }],
        handoffs: [{ agentId: 'sales', type: 'send_offer', title: `Offer + pricing for ${lead.name}`, description: `Lead ${lead.id}; demo ${url}`, priority: 'High', payload: { leadId: lead.id, mockupId: mock.id }, dedupeKey: `offer:${lead.id}` }]
      };
    }

    // Social / marketing posts (Boss asks e.g. "write 3 LinkedIn posts about our new service")
    const req = parsePostRequest(String(task.description || '').toLowerCase().includes(String(task.title).toLowerCase().slice(0, 40)) ? task.description : `${task.title} ${task.description}`);
    const facts = {
      agency: config.agencyName, from: `$${config.packages[0].price}`, days: config.packages[0].days, care: `$${config.supportPlans[0].price}`, city: config.defaultCity,
      leads: db.count('leads'), mockups: db.count('mockups'), live: db.count('projects', p => p.status === 'Live'),
      sample: db.all('leads')[0]?.categoryLabel?.toLowerCase() || 'local café'
    };
    let drafts = null;
    if (llm.enabled()) {
      drafts = await llm.json({ system: 'You are a social media copywriter for a web-design agency. Reply with JSON only.',
        prompt: `Write ${req.count} distinct posts for ${req.platforms.join(', ')} about: ${req.topic}.\nReal agency facts you may use: ${JSON.stringify(facts)}.\nReturn [{"platform":"linkedin","title":"...","body":"... (<=900 chars)"}].` });
      if (!Array.isArray(drafts)) drafts = null;
    }
    if (!drafts) drafts = Array.from({ length: req.count }, (_, i) => ({ platform: (req.plan || req.platforms)[i % (req.plan || req.platforms).length], ...ANGLES[i % ANGLES.length](req.topic, facts) }));

    const canPublish = config.releases.socialPosts && !!config.postsWebhookUrl;
    const saved = [];
    for (const d of drafts.slice(0, req.count)) {
      let status = 'Ready', publishedAt = null, error = null;
      if (canPublish) {
        try {
          const r = await fetch(config.postsWebhookUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d), signal: AbortSignal.timeout(15000) });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          status = 'Published'; publishedAt = new Date().toISOString();
        } catch (e) { error = e.message; }
      }
      saved.push(db.insert('posts', { platform: String(d.platform || 'linkedin').toLowerCase(), title: d.title, body: d.body, status, publishedAt, error, taskId: task.id }));
    }
    const published = saved.filter(p => p.status === 'Published').length;
    return {
      output: `${saved.length} post(s) written for ${[...new Set(req.platforms)].join(', ')} — ${published} published, ${saved.length - published} ready ${canPublish ? '' : '(social publishing is held: set POSTS_WEBHOOK_URL + RELEASE_SOCIAL_POSTS=true to auto-publish, or click Publish in the dashboard)'}.\n\n` +
        saved.map((p, i) => `#${i + 1} [${p.platform}] ${p.title}\n${p.body}`).join('\n\n'),
      link: '/app#reports', artifacts: saved.map(p => ({ type: 'post', id: p.id }))
    };
  }
};
