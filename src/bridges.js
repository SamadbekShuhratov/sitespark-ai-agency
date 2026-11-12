// Automation bridges: Google Sheets ledger, Email, LLM.
// The Sheets + Email bridge talks to ONE Google Apps Script web app
// (apps-script/Code.gs) deployed from the Boss's own Google account, so the
// ledger lives in his Sheet and email is sent from his Gmail. No OAuth app needed.
import { config } from './config.js';
import { fmtLocal } from './util.js';

export const LEDGER_COLUMNS = ['Task ID', 'Timestamp', 'Assigned By', 'Agent Name', 'Task Description', 'Priority', 'Status',
  'Output / Result Link', 'Completion Time', 'Title', 'Deadline', 'Blocked Reason', 'Duration (min)'];

export function taskToRow(t, agentName) {
  return [t.id, fmtLocal(t.createdAt), t.assignedBy, agentName, `${t.title}${t.description ? ' — ' + t.description : ''}`.slice(0, 1500),
    t.priority, t.status, t.outputLink || (t.output || '').slice(0, 300), t.completedAt ? fmtLocal(t.completedAt) : '',
    t.title, t.deadline || '', t.blockedReason || '', t.durationMin ?? ''];
}

async function callAppsScript(payload, timeoutMs = 20000) {
  if (!config.sheetsWebhookUrl) throw new Error('SHEETS_WEBHOOK_URL not configured');
  const res = await fetch(config.sheetsWebhookUrl, {
    method: 'POST', redirect: 'follow', signal: AbortSignal.timeout(timeoutMs),
    headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // Apps Script reads e.postData.contents
    body: JSON.stringify({ secret: config.sheetsSecret, ...payload })
  });
  const text = await res.text();
  let body; try { body = JSON.parse(text); } catch { throw new Error(`Apps Script returned non-JSON (HTTP ${res.status}): ${text.slice(0, 120)}`); }
  if (!body.ok) throw new Error(body.error || 'Apps Script error');
  return body;
}

export function createLedger({ db, log, agentName }) {
  const pending = new Map(); // taskId -> latest task (coalesces rapid status changes)
  let running = false; let lastOk = null; let lastError = null; let synced = 0;
  async function drain() {
    if (running || !config.sheetsWebhookUrl) return;
    running = true;
    try {
      while (pending.size) {
        const batch = [...pending.values()].slice(0, 25);
        batch.forEach(t => pending.delete(t.id));
        try {
          await callAppsScript({ action: 'upsertTasks', columns: LEDGER_COLUMNS, rows: batch.map(t => taskToRow(t, agentName(t.agentId))) });
          lastOk = new Date().toISOString(); lastError = null; synced += batch.length;
          for (const t of batch) db.update('tasks', t.id, { ledgerSyncedAt: lastOk });
        } catch (e) {
          lastError = e.message; log.warn('ledger', 'Sheet sync failed, will retry', { error: e.message, count: batch.length });
          batch.forEach(t => pending.set(t.id, db.get('tasks', t.id) || t));
          setTimeout(drain, 15000);
          break;
        }
      }
    } finally { running = false; }
  }
  return {
    enabled: () => !!config.sheetsWebhookUrl,
    upsert(task) { if (!config.sheetsWebhookUrl) return; pending.set(task.id, task); setTimeout(drain, 400); },
    resyncAll() { for (const t of db.all('tasks')) pending.set(t.id, t); return drain(); },
    async fetchTasks() { return (await callAppsScript({ action: 'listTasks' })).rows || []; },
    status: () => ({ enabled: !!config.sheetsWebhookUrl, lastOk, lastError, pending: pending.size, synced, sheetUrl: config.sheetUrl || null }),
    async snapshot(data) { return callAppsScript({ action: 'saveSnapshot', data: JSON.stringify(data) }, 60000); },
    async loadSnapshot() { const r = await callAppsScript({ action: 'loadSnapshot' }, 60000); return r.data ? JSON.parse(r.data) : null; }
  };
}

// ---------------- Email ----------------
// Route order: Resend API (if key) -> Apps Script MailApp (Boss's Gmail) -> stored only.
export function createMailer({ db, log }) {
  async function deliver({ to, subject, html, text, replyTo }) {
    if (config.resendApiKey && config.resendFrom) {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST', signal: AbortSignal.timeout(20000),
        headers: { Authorization: `Bearer ${config.resendApiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: config.resendFrom, to: [to], subject, html, text, reply_to: replyTo || config.agencyEmail || undefined })
      });
      if (!r.ok) throw new Error(`Resend HTTP ${r.status}: ${(await r.text()).slice(0, 150)}`);
      return 'resend';
    }
    if (config.sheetsWebhookUrl) {
      await callAppsScript({ action: 'sendEmail', to, subject, html, text, replyTo: replyTo || config.agencyEmail || '' });
      return 'gmail-apps-script';
    }
    throw new Error('No email route configured (set SHEETS_WEBHOOK_URL or RESEND_API_KEY)');
  }
  return {
    enabled: () => !!((config.resendApiKey && config.resendFrom) || config.sheetsWebhookUrl),
    // kind: 'internal' (to the Boss — delivery, never held) | 'client' (outbound — held unless released)
    async send({ to, subject, html, text, kind = 'internal', meta = {} }) {
      const rec = db.insert('emails', { to, subject, html, text, kind, meta, status: 'queued' });
      if (!to) { db.update('emails', rec.id, { status: 'no-recipient' }); return db.get('emails', rec.id); }
      if (kind === 'client' && !config.releases.clientEmail && !meta.approved) {
        db.update('emails', rec.id, { status: 'held' });
        return db.get('emails', rec.id);
      }
      try {
        const route = await deliver({ to, subject, html, text });
        db.update('emails', rec.id, { status: 'sent', route, sentAt: new Date().toISOString() });
        log.info('mail', `Email sent (${kind}) via ${route}`, { to, subject });
      } catch (e) {
        db.update('emails', rec.id, { status: 'failed', error: e.message });
        log.error('mail', 'Email failed', { to, subject, error: e.message });
      }
      return db.get('emails', rec.id);
    },
    async releaseHeld(emailId) {
      const e = db.get('emails', emailId); if (!e) return null;
      try { const route = await deliver(e); db.update('emails', e.id, { status: 'sent', route, sentAt: new Date().toISOString() }); }
      catch (err) { db.update('emails', e.id, { status: 'failed', error: err.message }); }
      return db.get('emails', e.id);
    }
  };
}

// ---------------- LLM (optional) ----------------
// Agents work without an LLM (deterministic templates); with ANTHROPIC_API_KEY they
// write richer copy and the PM chat can answer open questions — always grounded in
// a JSON snapshot of real data passed in the prompt.
export function createLlm({ log }) {
  return {
    enabled: () => !!config.anthropicApiKey,
    async complete({ system, prompt, maxTokens = 900 }) {
      if (!config.anthropicApiKey) return null;
      try {
        const r = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST', signal: AbortSignal.timeout(45000),
          headers: { 'x-api-key': config.anthropicApiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
          body: JSON.stringify({ model: config.llmModel, max_tokens: maxTokens, system, messages: [{ role: 'user', content: prompt }] })
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
        const b = await r.json();
        return (b.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n').trim();
      } catch (e) { log.warn('llm', 'LLM call failed, using template fallback', { error: e.message }); return null; }
    },
    async json(opts) {
      const t = await this.complete(opts); if (!t) return null;
      const m = t.match(/\{[\s\S]*\}|\[[\s\S]*\]/); if (!m) return null;
      try { return JSON.parse(m[0]); } catch { return null; }
    }
  };
}
