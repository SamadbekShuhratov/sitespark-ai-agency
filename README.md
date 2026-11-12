# ⚡ SiteSpark — Autonomous AI Web Agency

An agency of **8 autonomous AI employees** (1 Project Manager + 7 specialists) that:

1. **finds real local businesses with no website** (OpenStreetMap),
2. builds each one a **free personalised demo website**,
3. sends a **proposal with prices and support plans** (Starter $149 · Business $349 · Pro $699 · support $15–79/mo),
4. when the owner accepts online: **e-signed agreement + onboarding form** (texts, services & prices, domain, colours, timeline),
5. **builds the real site** — frontend + backend (contact/booking API, protected client inbox),
6. **tests it** — 30+ checks: pages, links, redirects, 404, security headers, SEO, form validation, rate limits, **auth 401/200**, **server error logs**,
7. **launches it** — domain check (RDAP), hosting (Netlify API or the agency server), HTTPS, DNS verification, **handover email** to the client,
8. runs **support** — client tickets are triaged and escalated.

The **Boss Command Center** dashboard lets the Boss sign in, assign tasks to the PM or any employee, watch a live task board, read reports (charts, CSV, PDF), chat with the PM and each employee (answers come from real data), and approve held actions. Every task is mirrored to a **Google Sheet ledger** and the PM **emails a daily status report**.

> Course: *Design, Deploy & Manage an Autonomous AI Agency*. Proposal → [`docs/PROPOSAL.md`](docs/PROPOSAL.md) · Agency plan, 8 role definitions & workflow diagram → [`docs/AGENCY_PLAN.md`](docs/AGENCY_PLAN.md)

---

## Architecture

```
Browser (Boss) ──HTTPS──► Node server (server.js, zero npm dependencies)
                          ├─ Boss Command Center  /login /app  (+ SSE live updates /api/events)
                          ├─ Task engine (src/engine.js) — 8 agents in src/agents/*
                          ├─ Client pages  /demo/:slug  /p/:token  /c/:token  /intake/:token
                          ├─ Hosted client sites  /sites/:slug/*  + API /api/sites/:slug/contact
                          ├─ Client inbox  /sites/:slug/admin  (HTTP Basic auth)
                          └─ JSON store (data/sitespark.json) ──snapshot──► Google Drive
                                   │
                                   ├──► Google Apps Script web app (apps-script/Code.gs)
                                   │      ├─ Sheet "Ledger" (upsert every task change)
                                   │      ├─ Gmail (daily report, client emails)
                                   │      └─ time triggers: dailyReport 19:00, keepAlive 10 min
                                   ├──► OpenStreetMap Overpass (leads) · IANA RDAP (domains)
                                   ├──► Netlify API (optional per-client hosting)
                                   └──► Claude API (optional: richer copy, open-ended chat)
```

| Folder | What |
|---|---|
| `src/agents/` | `pm`, `scout`, `designer`, `sales`, `contracts`, `developer`, `qa`, `devops` — the 7+1 employees |
| `src/engine.js` | Queued → In Progress → Completed/Blocked, priorities, hand-offs, retry, crash recovery |
| `src/bridges.js` | **Automation bridges**: Sheets ledger, Email, LLM |
| `src/chat.js` | PM/employee chat — deterministic answers from the DB, task creation from chat, LLM fallback grounded in a data snapshot |
| `src/reports.js` | Per-employee & agency reports, KPI series, CSV |
| `src/public.js` | Client-facing pages, site hosting, site backend, client inbox |
| `src/sitegen/` | Demo & full-site generator |
| `public/` | Dashboard (vanilla JS, CSP-safe, SVG charts) |
| `apps-script/Code.gs` | Google Sheets / Gmail / Drive bridge + daily trigger |
| `employees/<id>/` | ai-employees kit per employee: `employee.json`, `ROLE.md`, `RELEASES.md`, `.installed.json` |
| `tests/` | End-to-end test of the whole pipeline over HTTP |

---

## Run locally

```bash
node -v                        # 20 or newer
cp .env.example .env           # set BOSS_PASSWORD, SESSION_SECRET at least
npm test                       # e2e tests (auth, full pipeline, QA, chat, reports)
npm run selftest               # every employee kit's self-test
npm start                      # http://localhost:3000  → sign in as boss
```

No `npm install` is needed — there are no dependencies.

## Google Sheet & email (ledger + daily report)

1. Create a Google Sheet **“SiteSpark Ledger”** → *Extensions → Apps Script* → paste `apps-script/Code.gs`.
2. *Project Settings → Script properties*: `SECRET` (random string), `DASHBOARD_URL` (your public URL), `CRON_SECRET` (same as the server's).
3. *Deploy → New deployment → Web app* — Execute as **Me**, access **Anyone** → copy the `/exec` URL.
4. Run the function **`installDailyTrigger`** once and authorise (creates the Ledger header, a 19:00 Asia/Tashkent daily-report trigger and a 10-minute keep-alive).
5. On the server set `SHEETS_WEBHOOK_URL` (the /exec URL), `SHEETS_SECRET` (= SECRET), `SHEET_URL` (the sheet's *Share → Anyone with link can view* URL) and `BOSS_EMAIL`.
6. In the dashboard: *Logs & integrations → Re-sync ledger*; *Employees → Send daily report now* to test the email.

The ledger columns are: **Task ID | Timestamp | Assigned By | Agent Name | Task Description | Priority | Status | Output / Result Link | Completion Time** (+ Title, Deadline, Blocked Reason, Duration).

## Deploy (public URL)

**Render (free):** push this repo to GitHub → Render → *New → Blueprint* → pick the repo (`render.yaml`). Set `BOSS_PASSWORD`, `PUBLIC_BASE_URL` (e.g. `https://sitespark.onrender.com`), `BOSS_EMAIL`, `SHEETS_WEBHOOK_URL`, `SHEETS_SECRET`, `SHEET_URL`. Free instances sleep and have no persistent disk: the Apps Script `keepAlive` trigger wakes it, and the full state is snapshotted to Google Drive every 10 minutes and restored on boot.
**Railway / Fly / VPS:** `docker build -t sitespark . && docker run -p 3000:3000 -v sitespark:/data --env-file .env sitespark` (persistent volume at `/data`).

Optional: `NETLIFY_TOKEN` (each client site gets its own Netlify site + HTTPS), `ANTHROPIC_API_KEY` (richer copy & open-ended chat), `RESEND_API_KEY`/`RESEND_FROM` (email from your own domain), `POSTS_WEBHOOK_URL` + `RELEASE_SOCIAL_POSTS=true` (auto-publish posts via Make/Zapier/Buffer).

**Test credentials for the lecturer:** username `boss`, password = the `BOSS_PASSWORD` you set (write both in the submission).

## Customer side & Test Lab

* **`/` — agency website** (public, English): packages, care plans, AI team, and a **“Get a free demo”** form. A business owner submits it → lands on **`/r/<token>` live status page** that follows the AI team step by step (demo → offer → agreement → build & QA → live) and shows the next action button.
* Other customer pages: `/demo/<slug>` demo · `/p/<token>` offer (choose package/plan, accept or decline) · `/c/<token>` e-sign agreement · `/intake/<token>` onboarding form · `/sites/<slug>/` the built site · `/sites/<slug>/admin` client inbox (messages + “request a change” ticket).
* **Dashboard → 🧪 Test Lab** (Boss only): every customer link for every lead in one table with progress dots, the client-inbox login of each built site, QA report links, a form to add a business manually (no lead search needed), and **“Run a sample task for all 8 employees”**.

## Using it (what to show in the video)

1. **Employees** → *Find new leads* (e.g. Tashkent, cafés, 10). Watch the **Live task board**: Bekzod → Malika (demos) → Sardor (offers).
2. **Leads** shows real businesses with OSM links; **Clients & sites** shows demos and proposal links.
3. Open a proposal link as the client → choose package → accept → sign → fill the onboarding form. Nilufar → Timur → Kamola → Rustam run automatically until the site is **Live**; open the QA report (30+ checks) and the live site.
4. **Assign task** to the PM ("Find 5 dentists in Samarkand") and to one employee; watch statuses move; check the Google Sheet updating.
5. **Chat** with Aziza — the six required questions are the suggestion chips; the last one creates a task.
6. **Reports** → daily/weekly, charts, CSV, PDF. **Approvals** → release held emails / domain spend.

## Security notes
scrypt password hashing · HMAC-signed HttpOnly/SameSite=Strict session cookie (Secure on HTTPS) · login rate limit (5 fails / 15 min) · Origin check on all mutating API calls (CSRF) · strict CSP and security headers on every response · request body limits · client inbox passwords stored hashed + AES-256-GCM encrypted, never logged · secrets redacted from logs by key name · contact API with validation, honeypot and per-IP rate limiting.

## Ethics & limits
Leads come from public OpenStreetMap data; nothing is invented (unreachable source → task Blocked with reason). Emails to businesses are held for Boss approval by default and contain an opt-out; declining a proposal marks the business opted-out. Domain registration costs money and is never automatic. An OSM entry without a `website` tag usually — not always — means the business has no site; Sardor's call script lets the Boss confirm before pitching.
