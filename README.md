<div align="center">

<!-- Agar loyihada logotip fayli bo'lsa, yo'lini to'g'rilab qo'ying (masalan: public/assets/logo.svg) -->
<!-- <img src="public/logo.svg" alt="SiteSpark logo" width="88"> -->

# ⚡ SiteSpark

**An autonomous AI web agency run by 8 AI employees.**

Finds local businesses without websites, builds personalized demos, sends proposals, signs contracts, develops & tests full-stack sites, and launches them — all managed from one Command Center.

[![Node.js 20+](https://img.shields.io/badge/node-20%2B-1e3b35?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Zero dependencies](https://img.shields.io/badge/dependencies-0-1e3b35)](#run-locally)
[![AI Team](https://img.shields.io/badge/AI%20employees-8%20agents-1e3b35)](#the-8-autonomous-ai-employees)
[![Google Workspace](https://img.shields.io/badge/sync-Sheets%20%7C%20Gmail%20%7C%20Drive-f5d547)](#google-sheet--email-integration)

[Quick start](#run-locally) · [How it works](#the-8-step-autonomous-pipeline) · [Architecture](#architecture) · [Google Integration](#google-sheet--email-integration) · [Deploy](#deploy-public-url) · [Security](#security)

</div>

---

## Why SiteSpark?

Running a web agency usually means juggling lead generation, cold outreach, mockups, contracts, coding, QA testing, and deployment manually. 

**SiteSpark** automates the entire agency lifecycle using **1 Project Manager (Aziza)** and **7 specialized AI agents**. From discovering real local businesses on OpenStreetMap to handing over a tested, live website with a protected client inbox, every task is tracked in real time, synced to a **Google Sheet ledger**, and summarized in a **daily email report**.

> **Course Project:** *Design, Deploy & Manage an Autonomous AI Agency*  
> 📄 Proposal → [`docs/PROPOSAL.md`](docs/PROPOSAL.md) · 🗺️ Agency Plan, 8 Role Definitions & Workflow → [`docs/AGENCY_PLAN.md`](docs/AGENCY_PLAN.md)

---

## The 8-Step Autonomous Pipeline

| Step | Stage | What happens automatically |
|---|---|---|
| **1** | 🔍 **Lead Discovery** | Finds real local businesses with no website via **OpenStreetMap Overpass API**. |
| **2** | 🎨 **Free Demo Build** | Generates a personalized preview website (`/demo/:slug`) tailored to the business. |
| **3** | 💼 **Proposal & Pricing** | Sends an interactive offer (`/p/:token`) with tiers (**Starter $149** · **Business $349** · **Pro $699**) and care plans (**$15–79/mo**). |
| **4** | ✍️ **Contract & Onboarding** | When accepted online: generates an e-signed agreement (`/c/:token`) and collects brand assets via an onboarding form (`/intake/:token`). |
| **5** | 💻 **Full-Stack Build** | Builds the production frontend + backend (contact/booking API and HTTP Basic protected client inbox). |
| **6** | 🧪 **Automated QA** | Runs **30+ checks**: pages, links, redirects, 404s, security headers, SEO, form validation, rate limits, auth `401/200`, and server error logs. |
| **7** | 🚀 **Launch & Handover** | Checks domain availability (**IANA RDAP**), deploys (Netlify API or agency server), verifies HTTPS/DNS, and sends the handover email. |
| **8** | 🛠️ **Ongoing Support** | Triages incoming client change requests and support tickets, escalating when needed. |

---

## Key Features

| | |
|---|---|
| 🎛️ **Boss Command Center** | Sign in to assign tasks to the PM or any specialist, watch the live SSE task board, and approve held actions (emails, domain spend). |
| 💬 **Data-Grounded AI Chat** | Chat directly with PM Aziza or any employee — answers are pulled deterministically from live database metrics, with task creation from chat. |
| 📊 **Reports & Analytics** | View daily/weekly agency and per-employee KPI series with SVG charts, plus one-click **CSV** and **PDF** exports. |
| 📒 **Google Workspace Sync** | Every task change upserts to a **Google Sheet Ledger**; Apps Script sends a **19:00 daily status email** and snapshots state to **Google Drive**. |
| 🌐 **Public Agency & Client Portal** | Public landing page (`/`) with a *"Get a free demo"* form leading to a live step-by-step tracker (`/r/<token>`), plus a protected client inbox (`/sites/<slug>/admin`). |
| 🧪 **Boss Test Lab** | Inspect every customer link, progress dot, client-inbox login, and QA report in one table — or run a sample task across all 8 employees in one click. |

---

## Run Locally

> **Requirements:** Node.js **20 or newer**. Zero `npm install` needed — built with zero external dependencies.

**1 · Clone & configure environment**

```bash
git clone [https://github.com/SamadbekShuhratov/sitespark.git]
cd sitespark
cp .env.example .env
