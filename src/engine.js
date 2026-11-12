// Task engine: every unit of work is a task in the ledger. Each employee picks up
// its highest-priority Queued task, moves it to In Progress, does the work, and
// ends it Completed (with output + link) or Blocked (with a reason). Completed work
// may hand off follow-up tasks, which the Project Manager assigns.
import { config } from './config.js';
import { EMPLOYEES, byId } from './employees.js';
import { nowIso, sleep } from './util.js';

export const STATUSES = ['Queued', 'In Progress', 'Blocked', 'Completed'];
export const PRIORITIES = ['Urgent', 'High', 'Medium', 'Low'];
const PRANK = { Urgent: 0, High: 1, Medium: 2, Low: 3 };

export class Blocked extends Error { constructor(reason) { super(reason); this.blocked = true; } }

export function createEngine({ db, log, ledger, agents, ctxBase }) {
  const busy = new Set();
  let timer = null;

  function assign({ title, description = '', agentId, priority = 'Medium', deadline = null, assignedBy = 'Boss', type = 'freeform', payload = {}, parentId = null, dedupeKey = null }) {
    if (!byId(agentId)) throw new Error(`Unknown employee: ${agentId}`);
    if (!PRANK.hasOwnProperty(priority)) priority = 'Medium';
    if (dedupeKey) {
      const dup = db.findOne('tasks', t => t.dedupeKey === dedupeKey && t.status !== 'Completed');
      if (dup) return dup;
    }
    const task = db.insert('tasks', {
      title: String(title).slice(0, 200), description: String(description).slice(0, 4000), agentId, priority, deadline,
      assignedBy, type, payload, parentId, dedupeKey, status: 'Queued', history: [{ status: 'Queued', at: nowIso(), by: assignedBy }]
    });
    ledger.upsert(task);
    log.info('engine', `${task.id} assigned to ${agentId} by ${assignedBy}: ${task.title}`);
    setImmediate(tick);
    return task;
  }

  function setStatus(id, status, extra = {}, by = 'system') {
    const t = db.update('tasks', id, (doc) => ({
      ...extra, status,
      history: [...(doc.history || []), { status, at: nowIso(), by, note: extra.blockedReason || undefined }]
    }));
    if (t) ledger.upsert(t);
    return t;
  }

  async function run(task) {
    const agent = agents[task.agentId];
    busy.add(task.agentId);
    const started = Date.now();
    setStatus(task.id, 'In Progress', { startedAt: nowIso(), blockedReason: '' }, task.agentId);
    try {
      const result = (await agent.handle(task, { ...ctxBase, engine: api, task })) || {};
      const wait = config.minWorkMs - (Date.now() - started); if (wait > 0) await sleep(wait);
      const done = nowIso();
      setStatus(task.id, result.status === 'Blocked' ? 'Blocked' : 'Completed', {
        output: result.output || 'Done.', outputLink: result.link || '', artifacts: result.artifacts || [],
        blockedReason: result.status === 'Blocked' ? result.reason : '',
        completedAt: result.status === 'Blocked' ? null : done,
        durationMin: Math.round((Date.now() - started) / 600) / 100
      }, task.agentId);
      for (const h of result.handoffs || []) assign({ assignedBy: `${byId('pm').name} (PM)`, parentId: task.id, ...h });
      log.info('engine', `${task.id} ${result.status === 'Blocked' ? 'blocked' : 'completed'} by ${task.agentId}`);
    } catch (e) {
      const wait = config.minWorkMs - (Date.now() - started); if (wait > 0) await sleep(wait);
      const reason = e.blocked ? e.message : `Error: ${e.message}`;
      setStatus(task.id, 'Blocked', { blockedReason: reason, durationMin: Math.round((Date.now() - started) / 600) / 100 }, task.agentId);
      (e.blocked ? log.warn : log.error)('engine', `${task.id} blocked: ${reason}`, e.blocked ? undefined : { stack: e.stack?.split('\n').slice(0, 3).join(' | ') });
    } finally {
      busy.delete(task.agentId);
      setImmediate(tick);
    }
  }

  function tick() {
    for (const emp of EMPLOYEES) {
      if (busy.has(emp.id)) continue;
      const next = db.find('tasks', t => t.agentId === emp.id && t.status === 'Queued')
        .sort((a, b) => (PRANK[a.priority] - PRANK[b.priority]) || a.createdAt.localeCompare(b.createdAt))[0];
      if (next) run(next);
    }
  }

  // Tasks left "In Progress" by a crash/restart are re-queued at boot.
  function recover() {
    for (const t of db.find('tasks', t => t.status === 'In Progress')) setStatus(t.id, 'Queued', {}, 'recovery');
  }

  const api = {
    assign, setStatus, tick,
    isBusy: (id) => busy.has(id),
    retry(id, by = 'Boss') { const t = db.get('tasks', id); if (!t || t.status !== 'Blocked') return null; const r = setStatus(id, 'Queued', { blockedReason: '' }, by); setImmediate(tick); return r; },
    start() { recover(); timer = setInterval(tick, config.tickMs); tick(); },
    stop() { clearInterval(timer); },
    async idle(timeoutMs = 60000) { // test helper: wait until nothing queued/running
      const end = Date.now() + timeoutMs;
      while (Date.now() < end) {
        if (!busy.size && !db.count('tasks', t => t.status === 'Queued')) return true;
        await sleep(100);
      }
      return false;
    }
  };
  return api;
}
