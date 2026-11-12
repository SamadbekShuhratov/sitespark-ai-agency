import crypto from 'node:crypto';
import { config } from './config.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const slugify = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[ʻʼ'`’‘]/g, '').replace(/[^a-z0-9а-яё]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'site';
export const token = (n = 18) => crypto.randomBytes(n).toString('base64url');
export const nowIso = () => new Date().toISOString();
export const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ---- dates in the agency's timezone ----
const dayFmt = () => new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
export const dayKey = (d = new Date()) => dayFmt().format(new Date(d)); // YYYY-MM-DD local
export const localHour = (d = new Date()) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: config.timezone, hour: '2-digit', hourCycle: 'h23' }).format(d));
export const fmtLocal = (d) => d ? new Intl.DateTimeFormat('en-GB', { timeZone: config.timezone, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(d)) : '';
export function isToday(ts) { return !!ts && dayKey(ts) === dayKey(); }
export function daysAgoKey(n) { return dayKey(Date.now() - n * 86400000); }
export function inLastDays(ts, n) { return !!ts && dayKey(ts) >= daysAgoKey(n - 1); }
export function weekStartKey() { // Monday of the current local week
  const k = dayKey(); const d = new Date(k + 'T12:00:00Z'); const wd = (d.getUTCDay() + 6) % 7;
  return dayKey(d.getTime() - wd * 86400000);
}
export function inThisWeek(ts) { return !!ts && dayKey(ts) >= weekStartKey(); }

// Parse natural deadlines: "tomorrow", "today", "in 3 days", "2026-11-20", "friday"
export function parseDeadline(text) {
  if (!text) return null;
  const t = String(text).toLowerCase();
  const base = new Date(dayKey() + 'T18:00:00Z');
  const add = (n) => dayKey(base.getTime() + n * 86400000);
  let m;
  if ((m = t.match(/(\d{4}-\d{2}-\d{2})/))) return m[1];
  if (/\btoday\b|bugun/.test(t)) return add(0);
  if (/\btomorrow\b|ertaga/.test(t)) return add(1);
  if ((m = t.match(/in (\d+) days?/)) || (m = t.match(/(\d+) kun(dan)? (ichida|keyin)/))) return add(Number(m[1]));
  if (/next week|keyingi hafta/.test(t)) return add(7);
  const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  for (let i = 0; i < 7; i++) if (t.includes(days[i])) {
    const cur = base.getUTCDay(); let diff = (i - cur + 7) % 7; if (diff === 0) diff = 7; return add(diff);
  }
  return null;
}

// ---- symmetric encryption for the few secrets we must keep (client admin passwords) ----
function key() { return crypto.createHash('sha256').update('sitespark-enc:' + (config.sessionSecret || 'dev')).digest(); }
export function encrypt(text) {
  const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map(b => b.toString('base64url')).join('.');
}
export function decrypt(blob) {
  try {
    const [iv, tag, enc] = String(blob).split('.').map(s => Buffer.from(s, 'base64url'));
    const d = crypto.createDecipheriv('aes-256-gcm', key(), iv); d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
  } catch { return null; }
}

// ---- password hashing (scrypt, no dependency) ----
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(String(pw), salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64url')}$${h.toString('base64url')}`;
}
export function verifyPassword(pw, stored) {
  try {
    const [alg, s, h] = String(stored).split('$'); if (alg !== 'scrypt') return false;
    const want = Buffer.from(h, 'base64url');
    const got = crypto.scryptSync(String(pw), Buffer.from(s, 'base64url'), want.length, { N: 16384, r: 8, p: 1 });
    return crypto.timingSafeEqual(want, got);
  } catch { return false; }
}
export function safeEqual(a, b) {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ---- HTTP helpers ----
export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin'
};
export function send(res, status, body, headers = {}) {
  if (res.headersSent) return;
  const isBuf = Buffer.isBuffer(body);
  const payload = isBuf ? body : String(body ?? '');
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Length': Buffer.byteLength(payload), ...headers });
  res.end(res.req?.method === 'HEAD' ? undefined : payload);
}
export const html = (res, status, body, h = {}) => send(res, status, body, { 'Content-Type': 'text/html; charset=utf-8', ...h });
export const json = (res, status, obj, h = {}) => send(res, status, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...h });
export const redirect = (res, to, status = 302) => send(res, status, '', { Location: to });

export function readBody(req, limit = 200_000) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(Object.assign(new Error('Payload too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const ct = req.headers['content-type'] || '';
      try {
        if (ct.includes('application/json')) return resolve(raw ? JSON.parse(raw) : {});
        if (ct.includes('application/x-www-form-urlencoded')) return resolve(Object.fromEntries(new URLSearchParams(raw)));
        resolve(raw ? (raw.trim().startsWith('{') ? JSON.parse(raw) : { raw }) : {});
      } catch { reject(Object.assign(new Error('Invalid body'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}
export function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map(s => s.trim().split('=')).filter(p => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}
export function clientIp(req) {
  return (String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket?.remoteAddress || 'unknown';
}
export function baseUrlFrom(req) {
  if (config.publicBaseUrl) return config.publicBaseUrl.replace(/\/$/, '');
  const proto = (req.headers['x-forwarded-proto'] || '').split(',')[0] || (req.socket?.encrypted ? 'https' : 'http');
  return `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}`;
}
export const money = (n) => `${config.currency === 'USD' ? '$' : ''}${Number(n).toLocaleString('en-US')}${config.currency === 'USD' ? '' : ' ' + config.currency}`;
