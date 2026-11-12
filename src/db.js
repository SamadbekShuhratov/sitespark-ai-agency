// Tiny persistent document store (JSON file, atomic writes) with change events.
// Collections hold plain objects with an `id`. The Google Sheet is the mirrored
// ledger of tasks; a full snapshot can also be pushed to Drive via the Apps Script
// bridge so a free host with an ephemeral disk can restore after a restart.
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { nowIso } from './util.js';

export const COLLECTIONS = ['tasks', 'leads', 'mockups', 'proposals', 'contracts', 'projects', 'posts',
  'tickets', 'chats', 'logs', 'approvals', 'messages', 'emails', 'qaRuns', 'deployments', 'meta'];

const PREFIX = { tasks: 'T', leads: 'L', mockups: 'M', proposals: 'P', contracts: 'C', projects: 'J', posts: 'S',
  tickets: 'K', chats: 'H', logs: 'G', approvals: 'A', messages: 'E', emails: 'N', qaRuns: 'Q', deployments: 'D', meta: 'X' };

const CAPS = { logs: 3000, chats: 5000, emails: 2000, messages: 5000 };

export function createDb(file) {
  const events = new EventEmitter(); events.setMaxListeners(100);
  let data = blank();
  if (file && fs.existsSync(file)) {
    try { data = { ...blank(), ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch (e) { console.error('DB load failed, starting empty:', e.message); }
  }
  for (const c of COLLECTIONS) data[c] ||= [];
  data.counters ||= {};

  let timer = null;
  function persist() {
    if (!file) return;
    clearTimeout(timer);
    timer = setTimeout(flush, 150);
  }
  function flush() {
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
  }
  function nextId(col) {
    data.counters[col] = (data.counters[col] || 0) + 1;
    return `${PREFIX[col] || 'X'}-${String(data.counters[col]).padStart(4, '0')}`;
  }
  const db = {
    events,
    insert(col, obj) {
      const doc = { id: obj.id || nextId(col), createdAt: nowIso(), ...obj };
      data[col].push(doc);
      if (CAPS[col] && data[col].length > CAPS[col]) data[col].splice(0, data[col].length - CAPS[col]);
      persist(); events.emit('change', { col, op: 'insert', doc });
      return doc;
    },
    update(col, id, patch) {
      const doc = data[col].find(d => d.id === id);
      if (!doc) return null;
      Object.assign(doc, typeof patch === 'function' ? patch(doc) || {} : patch, { updatedAt: nowIso() });
      persist(); events.emit('change', { col, op: 'update', doc });
      return doc;
    },
    get: (col, id) => data[col].find(d => d.id === id) || null,
    findOne: (col, pred) => data[col].find(pred) || null,
    find: (col, pred = () => true) => data[col].filter(pred),
    all: (col) => data[col],
    remove(col, id) { const i = data[col].findIndex(d => d.id === id); if (i >= 0) { data[col].splice(i, 1); persist(); } return i >= 0; },
    count: (col, pred = () => true) => data[col].reduce((n, d) => n + (pred(d) ? 1 : 0), 0),
    getMeta(key, d = null) { return data.meta.find(m => m.id === key)?.value ?? d; },
    setMeta(key, value) {
      const m = data.meta.find(x => x.id === key);
      if (m) m.value = value; else data.meta.push({ id: key, value });
      persist();
    },
    snapshot: () => JSON.parse(JSON.stringify(data)),
    restore(obj) { data = { ...blank(), ...obj }; for (const c of COLLECTIONS) data[c] ||= []; data.counters ||= {}; flush(); events.emit('change', { col: '*', op: 'restore' }); },
    isEmpty: () => data.tasks.length === 0 && data.leads.length === 0,
    flush
  };
  return db;
}

function blank() { const o = { counters: {} }; for (const c of COLLECTIONS) o[c] = []; return o; }
