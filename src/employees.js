// The 7+1 team. `kit` = the ai-employees base kit each one is hired from
// (github.com/markfulton/ai-employees) before being re-specialised for SiteSpark.
export const EMPLOYEES = [
  { id: 'pm', name: 'Aziza', title: 'Project Manager (Chief of Staff)', kit: 'chief-of-staff', color: '#6d5efc',
    aliases: ['pm', 'project manager', 'chief of staff', 'manager', 'aziza'],
    summary: 'Routes every task, runs the client pipeline, audits all 7 employees, keeps the Google Sheet ledger, emails the Boss a daily report and answers the Boss in chat from real data.',
    kpis: ['Tasks delegated', 'Daily reports sent', 'Stuck/overdue tasks flagged'] },
  { id: 'scout', name: 'Bekzod', title: 'Lead Scout (Local Business Researcher)', kit: 'gtm-engineer', color: '#0ea5e9',
    aliases: ['scout', 'lead scout', 'researcher', 'lead researcher', 'research', 'sales team', 'bekzod'],
    summary: 'Finds real local businesses that have no website (OpenStreetMap / Overpass), scores them by reachability and hands the best ones to design.',
    kpis: ['Leads found today', 'Leads with phone/email', 'Avg lead score'] },
  { id: 'designer', name: 'Malika', title: 'Brand Designer & Content Writer', kit: 'social-media-employee', color: '#ec4899',
    aliases: ['designer', 'content writer', 'writer', 'content', 'brand designer', 'social', 'malika'],
    summary: 'Builds a personalised demo website (mock-up) for every lead and writes the agency\'s own social posts (LinkedIn, Instagram, Telegram).',
    kpis: ['Mock-ups built', 'Posts created', 'Posts published'] },
  { id: 'sales', name: 'Sardor', title: 'Sales & Proposal Strategist', kit: 'sales-employee', color: '#f59e0b',
    aliases: ['sales', 'sales strategist', 'outbound', 'proposal', 'sardor'],
    summary: 'Turns a lead + mock-up into an offer: pricing packages, support plans, a public proposal page and a personalised email / call script.',
    kpis: ['Offers prepared', 'Offers sent', 'Offers accepted', 'Win rate'] },
  { id: 'contracts', name: 'Nilufar', title: 'Contracts & Onboarding Manager', kit: 'sales-employee', color: '#10b981',
    aliases: ['contracts', 'contract', 'onboarding', 'legal', 'nilufar'],
    summary: 'Prepares the service agreement after acceptance, collects the e-signature, asks for all content the site needs (intake form) and fixes the delivery timeline.',
    kpis: ['Contracts signed', 'Intakes received', 'Signed revenue'] },
  { id: 'developer', name: 'Timur', title: 'Full-Stack Developer', kit: 'web-dev-employee', color: '#8b5cf6',
    aliases: ['developer', 'dev', 'full-stack', 'fullstack', 'engineer', 'timur'],
    summary: 'Builds the production site: responsive frontend, contact/booking backend, protected client inbox, sitemap, robots, redirects and security headers.',
    kpis: ['Sites built', 'Fixes shipped', 'Pages generated'] },
  { id: 'qa', name: 'Kamola', title: 'QA & Security Auditor', kit: 'seo-employee', color: '#ef4444',
    aliases: ['qa', 'tester', 'auditor', 'technical auditor', 'security', 'kamola'],
    summary: 'Tests every site before and after launch: HTTP status of all pages, broken links, redirects, 404, auth (401/200), form backend validation, rate limits, security headers, SEO and server error logs.',
    kpis: ['QA runs', 'Checks executed', 'Pass rate'] },
  { id: 'devops', name: 'Rustam', title: 'DevOps & Client Success', kit: 'customer-satisfaction-employee', color: '#14b8a6',
    aliases: ['devops', 'ops', 'deploy', 'hosting', 'support', 'client success', 'support triage', 'rustam'],
    summary: 'Checks domain availability, deploys to hosting (Netlify or the agency server), verifies HTTPS, hands the site over to the client and runs the support desk.',
    kpis: ['Sites live', 'Domains checked', 'Tickets received / resolved / escalated'] }
];

export const byId = (id) => EMPLOYEES.find(e => e.id === id);
export const agentName = (id) => { const e = byId(id); return e ? `${e.name} — ${e.title}` : id || 'Unassigned'; };

export function resolveAgent(text) {
  if (!text) return null;
  const t = String(text).toLowerCase().trim();
  const exact = EMPLOYEES.find(e => e.id === t || e.name.toLowerCase() === t || e.aliases.includes(t));
  if (exact) return exact;
  // longest alias contained in the text wins ("the content writer" -> designer)
  let best = null; let len = 0;
  for (const e of EMPLOYEES) for (const a of [...e.aliases, e.title.toLowerCase()]) {
    if (t.includes(a) && a.length > len) { best = e; len = a.length; }
  }
  return best;
}
