#!/usr/bin/env node
// Writes the 8 SiteSpark employee kits into ./employees/<id>/ following the
// ai-employees standard (github.com/markfulton/ai-employees, Standard 1.5):
// employee.json manifest, ROLE.md, RELEASES.md (member-owned guardrails), VERSION,
// a self-test script, and the .installed.json receipt (sha256/16 of every kit file,
// same format as the official installer's writeReceipt()).
//
//   node scripts/hire.mjs          # (re)generate all kits + receipts
//   node scripts/hire.mjs --check  # verify receipts: which kit files were edited since hire
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { EMPLOYEES } from '../src/employees.js';
import { config } from '../src/config.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'employees');
const VERSION = '1.0.0';
const hash = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 16);

const DETAILS = {
  pm: { inputs: 'Boss tasks & chat (dashboard), hand-off results from all 7 employees, client events (proposal accepted, contract signed, intake received, support ticket)', outputs: 'Delegated tasks, Google Sheet ledger rows, daily status email, midday audit, chat answers from real data', tools: 'Task engine, Google Sheets (Apps Script bridge), Gmail (Apps Script / Resend), optional Claude API for routing open requests', reports: 'Boss', handsTo: 'All 7 employees', routines: [['pm-audit', 'mon-sun', '13:00'], ['pm-daily-report', 'mon-sun', '19:00']] },
  scout: { inputs: 'City / category / count from the Boss or PM (or daily autopilot)', outputs: 'Lead records: name, category, phone, email, address, hours, socials, OSM link, reachability score', tools: 'OpenStreetMap Overpass API (free, no key), de-duplication against the lead DB', reports: 'PM', handsTo: 'Brand Designer (top leads → demo site)', routines: [['scout-lead-hunt', 'mon-fri', '09:00']] },
  designer: { inputs: 'Lead record (Scout); content requests from the Boss/PM', outputs: 'Personalised one-page demo website per lead (/demo/<slug>); agency social posts (LinkedIn/Instagram/Telegram)', tools: 'Site generator (category palettes & copy), optional Claude API for copy, optional publishing webhook (Make/Zapier/Buffer)', reports: 'PM', handsTo: 'Sales Strategist (demo → offer)', routines: [] },
  sales: { inputs: 'Lead + demo (Designer)', outputs: 'Public proposal page with packages & support plans, offer email (held for approval) or call/Telegram script', tools: 'Proposal pages, Gmail bridge (guardrailed), pricing config', reports: 'PM', handsTo: 'Contracts Manager (when the client accepts online)', routines: [] },
  contracts: { inputs: 'Accepted proposal (client), signed agreement + onboarding form (client)', outputs: 'Service agreement with e-signature record (name, time, IP, text hash), project brief, delivery timeline', tools: 'Contract template, e-sign page, intake form', reports: 'PM', handsTo: 'Full-Stack Developer (kick-off)', routines: [] },
  developer: { inputs: 'Project brief (Contracts), QA failures (QA), escalated tickets (DevOps)', outputs: 'Multi-page responsive site, contact/booking backend, protected client inbox, robots/sitemap/_headers/_redirects', tools: 'Site generator, agency backend API, scrypt + AES-GCM for client credentials', reports: 'PM', handsTo: 'QA & Security Auditor', routines: [] },
  qa: { inputs: 'Built site (Developer), deployed site (DevOps)', outputs: 'QA run with 30+ checks: pages, links, redirects, 404, security headers, SEO, backend validation, rate limit, auth 401/200, error logs', tools: 'HTTP test harness, server log store', reports: 'PM', handsTo: 'DevOps (pass) or Developer (fail)', routines: [] },
  devops: { inputs: 'QA-passed build, Boss approvals (domain spend), client support tickets', outputs: 'Live site (Netlify or agency server), domain/RDAP check, DNS records & verification, handover email, ticket triage', tools: 'Netlify API, IANA RDAP, Google DNS-over-HTTPS, Gmail bridge', reports: 'PM', handsTo: 'QA (post-launch smoke test), Developer (escalations)', routines: [] }
};

function kitFiles(e) {
  const d = DETAILS[e.id];
  const manifest = {
    schema: 'ai-employee/1', slug: `sitespark-${e.id}`, name: `${e.name} — ${e.title}`, role: e.title, version: VERSION, standard: '1.5',
    base_kit: e.kit, repository: 'https://github.com/markfulton/ai-employees', license: 'MIT', agency: config.agencyName,
    requires: { node: '>=20', harness: ['sitespark-engine', 'claude-code'] },
    reports_to: d.reports, hands_to: d.handsTo, kpis: e.kpis,
    connections: [], routines: d.routines.map(([id, days, fire]) => ({ id, days, fire, period_key: 'YYYY-MM-DD', browser: 'never' })),
    files: { kit: ['ROLE.md', 'VERSION', 'employee.json', 'scripts/**'], merge: [], member: ['RELEASES.md', '.installed.json', 'state/**', 'runlog.jsonl', 'PAUSED'] }
  };
  const role = `# ${e.name} — ${e.title}

Hired from the **${e.kit}** kit of [ai-employees](https://github.com/markfulton/ai-employees) and re-specialised for **${config.agencyName}**.

## Responsibilities
${e.summary}

## Inputs
${d.inputs}

## Outputs
${d.outputs}

## Tools & integrations
${d.tools}

## KPIs
${e.kpis.map(k => `- ${k}`).join('\n')}

## Workflow
Reports to: **${d.reports}** · Hands work to: **${d.handsTo}**

## Guardrails (Standard LAW 2)
- Outbound actions (emails to businesses, social publishing, spending such as domain purchase) are **held** unless released in \`RELEASES.md\` / the server's \`RELEASE_*\` variables. Held items appear in the dashboard **Approvals** page.
- Credentials are never written to any log, ledger row or report. Client inbox passwords are stored hashed (scrypt) and encrypted (AES-256-GCM) and only delivered to the client.
- Never invent data: when a source is unreachable the task is set to **Blocked** with the reason.

## Implementation
Runtime code: \`src/agents/${e.id}.js\` · task types handled are listed in that file's header.
`;
  const releases = `# Releases — ${e.name}

Shipped held on every channel. Only the Boss writes this file (mirrored by the server env vars).

| Channel | Released action | Since | Conditions |
|---|---|---|---|
${e.id === 'devops' ? `| Client site deploy (free hosting) | deploy | ${new Date().toISOString().slice(0, 10)} | Only after QA preview pass (RELEASE_DEPLOY=true) |\n` : ''}${e.id === 'contracts' || e.id === 'devops' ? `| Contract/handover emails to a client who accepted online | send | ${new Date().toISOString().slice(0, 10)} | Only to the address the client typed on the proposal page |\n` : ''}
Domain purchase / any spending: **never released** — always a Boss approval.
`;
  const selftest = `#!/usr/bin/env node
// Kit self-test (run by the ai-employees installer with --selftest)
const m = await import(new URL('../../../src/agents/${e.id}.js', import.meta.url));
const agent = m.${e.id};
if (!agent || typeof agent.handle !== 'function') { console.log('FAIL ${e.id}: no handle()'); process.exit(1); }
console.log('ok ${e.id}: agent module loads and exposes handle()');
`;
  return { 'employee.json': JSON.stringify(manifest, null, 2) + '\n', 'ROLE.md': role, 'RELEASES.md': releases, VERSION: VERSION + '\n', 'scripts/selftest.mjs': selftest };
}

const check = process.argv.includes('--check');
for (const e of EMPLOYEES) {
  const dir = path.join(ROOT, e.id);
  if (check) {
    const r = JSON.parse(fs.readFileSync(path.join(dir, '.installed.json'), 'utf8'));
    const edited = Object.entries(r.files).filter(([f, h]) => !fs.existsSync(path.join(dir, f)) || hash(path.join(dir, f)) !== h).map(([f]) => f);
    console.log(`${e.id.padEnd(10)} v${r.version} installed ${r.installed_on} — ${edited.length ? 'edited: ' + edited.join(', ') : 'unchanged'}`);
    continue;
  }
  for (const [rel, content] of Object.entries(kitFiles(e))) {
    const p = path.join(dir, rel); fs.mkdirSync(path.dirname(p), { recursive: true });
    if (rel === 'RELEASES.md' && fs.existsSync(p)) continue; // member-owned: never overwrite
    fs.writeFileSync(p, content);
  }
  const files = {};
  for (const rel of ['ROLE.md', 'VERSION', 'employee.json', 'scripts/selftest.mjs']) files[rel] = hash(path.join(dir, rel));
  const receipt = { schema: 'ai-employee-receipt/1', slug: `sitespark-${e.id}`, base_kit: e.kit, version: VERSION, standard: '1.5', installed_on: new Date().toISOString().slice(0, 10), files, pending: [] };
  fs.writeFileSync(path.join(dir, '.installed.json'), JSON.stringify(receipt, null, 2) + '\n');
  console.log(`hired ${e.name.padEnd(8)} ${e.title.padEnd(40)} from kit ${e.kit} → employees/${e.id}/`);
}
