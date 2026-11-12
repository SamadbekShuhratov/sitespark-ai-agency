// Central configuration. Everything comes from environment variables so the same
// code runs locally, on Render/Railway/Fly, or on a VPS. See .env.example.
import fs from 'node:fs';
import path from 'node:path';

// Minimal .env loader (no dependency). Real env vars always win.
const envFile = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

const env = (k, d) => (process.env[k] === undefined || process.env[k] === '' ? d : process.env[k]);
const bool = (k, d = false) => { const v = env(k); return v === undefined ? d : /^(1|true|yes|on)$/i.test(v); };
const num = (k, d) => { const v = Number(env(k)); return Number.isFinite(v) ? v : d; };

export const config = {
  env: env('NODE_ENV', 'production'),
  port: num('PORT', 3000),
  publicBaseUrl: env('PUBLIC_BASE_URL', ''), // e.g. https://sitespark.onrender.com (auto-detected from requests if empty)
  dataDir: path.resolve(env('DATA_DIR', './data')),
  timezone: env('TZ_AGENCY', 'Asia/Tashkent'),
  agencyName: env('AGENCY_NAME', 'SiteSpark AI Web Agency'),
  agencyEmail: env('AGENCY_EMAIL', ''), // reply-to shown to clients
  bossEmail: env('BOSS_EMAIL', ''), // daily report recipient

  // Boss login (only the Boss can sign in)
  bossUser: env('BOSS_USERNAME', 'boss'),
  bossPassword: env('BOSS_PASSWORD', ''), // plaintext (hashed in memory at boot) ...
  bossPasswordHash: env('BOSS_PASSWORD_HASH', ''), // ... or scrypt hash from `node scripts/hash-password.mjs`
  sessionSecret: env('SESSION_SECRET', ''),
  sessionHours: num('SESSION_HOURS', 12),
  cronSecret: env('CRON_SECRET', ''),

  // Integrations
  sheetsWebhookUrl: env('SHEETS_WEBHOOK_URL', ''), // Google Apps Script web-app URL (ledger + email + snapshot)
  sheetsSecret: env('SHEETS_SECRET', ''),
  sheetUrl: env('SHEET_URL', ''), // view link of the ledger sheet, shown in dashboard
  resendApiKey: env('RESEND_API_KEY', ''),
  resendFrom: env('RESEND_FROM', ''),
  anthropicApiKey: env('ANTHROPIC_API_KEY', ''),
  llmModel: env('LLM_MODEL', 'claude-sonnet-5-5'),
  netlifyToken: env('NETLIFY_TOKEN', ''),
  postsWebhookUrl: env('POSTS_WEBHOOK_URL', ''), // e.g. Make/Zapier/Buffer hook that publishes social posts
  overpassUrls: env('OVERPASS_URLS', 'https://overpass-api.de/api/interpreter,https://overpass.kumi.systems/api/interpreter').split(',').map(s => s.trim()).filter(Boolean),

  // Guardrails (ai-employees standard LAW 2): outbound actions are HELD unless the Boss releases them.
  releases: {
    clientEmail: bool('RELEASE_CLIENT_EMAIL', false), // send offers / handover emails to businesses
    socialPosts: bool('RELEASE_SOCIAL_POSTS', false), // publish posts through POSTS_WEBHOOK_URL
    deploy: bool('RELEASE_DEPLOY', true), // deploy client sites (free hosting, no spend)
    domainPurchase: false // spending money is never auto-released; always a Boss approval
  },

  // Engine
  tickMs: num('TICK_MS', 3000),
  minWorkMs: num('MIN_WORK_MS', 4000), // keep a task visibly "In Progress" at least this long
  autopilot: bool('AUTOPILOT', false), // PM schedules a daily lead hunt by itself
  defaultCity: env('DEFAULT_CITY', 'Tashkent'),
  leadsPerRun: num('LEADS_PER_RUN', 10),
  autoMockupsPerRun: num('AUTO_MOCKUPS_PER_RUN', 3),
  dailyReportHour: num('DAILY_REPORT_HOUR', 19),
  autopilotHour: num('AUTOPILOT_HOUR', 9),
  stuckMinutes: num('STUCK_MINUTES', 30),
  qaMaxAttempts: num('QA_MAX_ATTEMPTS', 2),

  currency: env('CURRENCY', 'USD'),
  packages: [
    { id: 'starter', name: 'Starter', price: 149, days: 3, pages: ['index'],
      features: ['One-page mobile site', 'Contact form with backend inbox', 'Google Maps & click-to-call', 'Basic SEO (title, meta, sitemap)', 'SSL/HTTPS'] },
    { id: 'business', name: 'Business', price: 349, days: 7, pages: ['index', 'services', 'about', 'contact'],
      features: ['Up to 4 pages', 'Contact form + protected client inbox', 'Services/price list', 'SEO + Google Business tips', 'Security headers & redirects', 'Custom domain setup'] },
    { id: 'pro', name: 'Pro', price: 699, days: 12, pages: ['index', 'services', 'about', 'contact', 'booking'],
      features: ['Everything in Business', 'Online booking / order requests', 'Gallery & testimonials', 'Uzbek / Russian / English text', 'Priority launch & analytics setup'] }
  ],
  supportPlans: [
    { id: 'basic', name: 'Basic Care', price: 15, features: ['Hosting & SSL renewal', 'Monthly backup', 'Uptime check'] },
    { id: 'care', name: 'Care', price: 39, features: ['Everything in Basic', '2 content edits / month', 'Support tickets in 48h'] },
    { id: 'growth', name: 'Growth', price: 79, features: ['Everything in Care', '5 edits / month', 'Monthly SEO & speed report', 'Support tickets in 24h'] }
  ]
};

export function isProd() { return config.env === 'production'; }
