# Agency Plan — SiteSpark AI Web Agency

**Type:** autonomous web agency for local businesses without a website · **Stack:** Node.js 20+ (zero dependencies), Google Apps Script (Sheets ledger, Gmail, Drive), optional Claude API & Netlify API · **Hosting:** Render / Railway / any VPS (Docker)

Each employee was hired from a base kit of the [ai-employees](https://github.com/markfulton/ai-employees) repository (Standard 1.5) and re-specialised; their manifests and `.installed.json` receipts are in `employees/<id>/`.

## The 7 + 1 team

| # | Employee | Base kit | Responsibilities | Inputs (from whom) | Outputs | Tools & integrations | KPIs | Reports to → hands to |
|---|---|---|---|---|---|---|---|---|
| 1 | **Aziza — Project Manager (Chief of Staff)** | chief-of-staff | Routes every task, runs the client pipeline, audits all 7 employees, keeps the ledger, daily email, answers the Boss in chat from real data | Boss tasks & chat; results of all employees; client events | Delegated tasks, ledger rows, daily status email, audits, chat answers | Task engine, Google Sheets, Gmail (Apps Script), optional Claude API | Tasks delegated; daily reports sent; stuck/blocked tasks flagged | Boss → all 7 |
| 2 | **Bekzod — Lead Scout** | gtm-engineer | Finds real local businesses with no website, de-duplicates, scores reachability | City/category/count from Boss or PM | Lead records (name, category, phone, email, address, hours, socials, OSM link, score) | OpenStreetMap Overpass API | Leads found/day; % with phone/email; avg score | PM → Designer |
| 3 | **Malika — Brand Designer & Content Writer** | social-media-employee | Personalised demo website per lead; the agency's own social posts | Lead (Scout); content requests (Boss/PM) | `/demo/<slug>` mock-ups; LinkedIn/Instagram/Telegram posts | Site generator, optional Claude API, publishing webhook | Mock-ups built; posts created; posts published | PM → Sales |
| 4 | **Sardor — Sales & Proposal Strategist** | sales-employee | Turns a demo into an offer: recommended package, pricing, support plans, outreach | Lead + demo (Designer) | Proposal page `/p/<token>`, offer email (held for approval) or call/Telegram script | Proposal pages, Gmail bridge | Offers prepared/sent/accepted; win rate | PM → Contracts |
| 5 | **Nilufar — Contracts & Onboarding Manager** | sales-employee | Service agreement, e-signature, onboarding form, timeline, project brief | Accepted proposal; signature + intake (client) | Agreement (signer name, time, IP, text hash), project & due date | Contract template, e-sign & intake pages | Contracts signed; intakes received; signed revenue | PM → Developer |
| 6 | **Timur — Full-Stack Developer** | web-dev-employee | Builds the site: pages, CSS, form JS, backend API, protected client inbox, robots/sitemap/_headers/_redirects; fixes | Brief (Contracts); QA failures; escalated tickets | Site build v1..n with preview URL | Site generator, backend API, scrypt + AES-GCM | Sites built; fixes shipped | PM → QA |
| 7 | **Kamola — QA & Security Auditor** | seo-employee | 30+ black-box tests before and after launch | Build (Developer); deployment (DevOps) | QA run report (pass/fail per check) | HTTP test harness, server logs | QA runs; checks executed; pass rate | PM → DevOps (pass) / Developer (fail) |
| 8 | **Rustam — DevOps & Client Success** | customer-satisfaction-employee | Domain RDAP check, deploy (Netlify or agency server), HTTPS, DNS verify, handover, support desk | QA-passed build; Boss approvals; client tickets | Live URL, DNS records, handover email, ticket triage | Netlify API, IANA RDAP, Google DNS, Gmail | Sites live; deployments; tickets received/resolved/escalated | PM → QA (smoke) / Developer |

### QA checklist run by Kamola (each site, preview and production)
Pages 200 + HTML · assets 200 · all internal links resolve · unknown path → custom 404 · `/index.html` → 301 canonical · missing slash → 301 · `http→https` (production) · CSP, nosniff, frame protection, Referrer-Policy, HSTS (https) · no version leak · title/description/viewport/lang · one `<h1>` · image alt · form valid → 201 · invalid → 400 · honeypot → 202 · GET → 405 · flood → 429 · inbox without/with wrong credentials → 401 · correct credentials → 200 · inbox JSON API → 401 · no 5xx/exceptions in server logs · response time & page weight.

### Guardrails (ai-employees LAW 2)
Outbound actions are **held** unless the Boss releases them: emails to businesses (`RELEASE_CLIENT_EMAIL`), social publishing (`RELEASE_SOCIAL_POSTS`). **Spending (domain registration) is never automatic** — always an Approval. No data is ever invented: if a source is unreachable the task becomes **Blocked** with the reason. Credentials never appear in logs, the ledger or reports.

## Workflow diagram

```mermaid
flowchart LR
  BOSS([Boss — Command Center]) -- tasks / chat --> PM[Aziza · Project Manager]
  BOSS -. direct task .-> SC & DS & SA & CO & DEV & QA & OPS
  PM -- daily email · answers --> BOSS
  PM <--> LEDGER[(Google Sheet ledger)]
  PM -- route --> SC[Bekzod · Lead Scout]
  SC -- top leads --> DS[Malika · Designer & Content]
  DS -- demo site --> SA[Sardor · Sales]
  SA -- proposal link --> CLIENT{{Business owner}}
  CLIENT -- accepts online --> CO[Nilufar · Contracts]
  CO -- e-sign + intake form --> CLIENT
  CO -- project brief --> DEV[Timur · Developer]
  DEV -- build --> QA[Kamola · QA & Security]
  QA -- fail --> DEV
  QA -- pass --> OPS[Rustam · DevOps & Support]
  OPS -- deployed --> QA
  OPS -- live site + inbox login --> CLIENT
  CLIENT -- support ticket --> OPS
  OPS -- escalate --> DEV
  SA & OPS -. held outbound / spend .-> APPROVE[[Boss approvals]]
```

Every arrow is a task in the ledger (Task ID, Timestamp, Assigned By, Agent Name, Description, Priority, Status, Output/Result Link, Completion Time, plus Deadline & Blocked Reason). Statuses: **Queued → In Progress → Completed** or **Blocked** (with reason; the Boss can Retry).
