// Structured logger: every line goes to stdout (host log drain) AND to the `logs`
// collection so the dashboard and the QA auditor can inspect them.
// Secrets are redacted by key name — credentials never land in a log (LAW 2).
const SECRET_KEYS = /pass(word)?|secret|token|api[_-]?key|authorization|cookie/i;

function redact(v, depth = 0) {
  if (v == null || depth > 4) return v;
  if (Array.isArray(v)) return v.map(x => redact(x, depth + 1));
  if (typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = SECRET_KEYS.test(k) ? '[redacted]' : redact(x, depth + 1);
    return o;
  }
  return v;
}

export function createLogger(db, { quiet = false } = {}) {
  function write(level, source, msg, meta) {
    const entry = { level, source, msg: String(msg), meta: meta ? redact(meta) : undefined, at: new Date().toISOString() };
    if (!quiet) console.log(JSON.stringify(entry));
    try { db?.insert('logs', entry); } catch { /* never let logging crash the app */ }
    return entry;
  }
  return {
    info: (s, m, meta) => write('info', s, m, meta),
    warn: (s, m, meta) => write('warn', s, m, meta),
    error: (s, m, meta) => write('error', s, m, meta),
    debug: (s, m, meta) => (process.env.DEBUG ? write('debug', s, m, meta) : null)
  };
}
export { redact };
