// Boss-only authentication: scrypt-hashed password, HMAC-signed stateless session
// cookie (HttpOnly, SameSite=Strict, Secure on https), login rate limiting and an
// Origin check on state-changing API calls (CSRF defence).
import crypto from 'node:crypto';
import { config } from './config.js';
import { hashPassword, verifyPassword, cookies, clientIp, safeEqual } from './util.js';

const COOKIE = 'ss_session';
let bossHash = null;
const failures = new Map(); // ip -> {count, until}

export function initAuth(log) {
  if (!config.sessionSecret) {
    config.sessionSecret = crypto.randomBytes(32).toString('hex');
    log?.warn('auth', 'SESSION_SECRET not set — generated a temporary one (sessions reset on restart). Set it in production.');
  }
  if (config.bossPasswordHash) bossHash = config.bossPasswordHash;
  else if (config.bossPassword) bossHash = hashPassword(config.bossPassword);
  else {
    const pw = crypto.randomBytes(9).toString('base64url');
    bossHash = hashPassword(pw);
    log?.warn('auth', `BOSS_PASSWORD not set — one-time password generated for user "${config.bossUser}". Check the server console.`);
    console.log(`\n  >>> Temporary Boss login: ${config.bossUser} / ${pw}  (set BOSS_PASSWORD to choose your own)\n`);
  }
}

function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', config.sessionSecret).update(body).digest('base64url');
  return `${body}.${mac}`;
}
function unsign(tok) {
  if (!tok || !tok.includes('.')) return null;
  const [body, mac] = tok.split('.');
  const want = crypto.createHmac('sha256', config.sessionSecret).update(body).digest('base64url');
  if (!safeEqual(mac, want)) return null;
  try { const p = JSON.parse(Buffer.from(body, 'base64url').toString()); return p.exp > Date.now() ? p : null; } catch { return null; }
}

export function rateLimited(req) {
  const f = failures.get(clientIp(req));
  return !!(f && f.count >= 5 && f.until > Date.now());
}
export function attemptLogin(req, username, password) {
  const ip = clientIp(req);
  if (rateLimited(req)) return { ok: false, status: 429, error: 'Too many failed attempts. Try again in 15 minutes.' };
  const okUser = safeEqual(String(username || '').trim().toLowerCase(), config.bossUser.toLowerCase());
  const okPw = verifyPassword(password || '', bossHash); // always run to keep timing flat
  if (okUser && okPw) {
    failures.delete(ip);
    const exp = Date.now() + config.sessionHours * 3600_000;
    return { ok: true, cookie: sessionCookie(req, sign({ u: config.bossUser, exp, n: crypto.randomBytes(6).toString('hex') }), config.sessionHours * 3600) };
  }
  const f = failures.get(ip) || { count: 0, until: 0 };
  f.count += 1; f.until = Date.now() + 15 * 60_000; failures.set(ip, f);
  return { ok: false, status: 401, error: 'Invalid username or password.' };
}
function isHttps(req) { return (req.headers['x-forwarded-proto'] || '').startsWith('https') || !!req.socket?.encrypted; }
function sessionCookie(req, value, maxAge) {
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`;
}
export const logoutCookie = (req) => sessionCookie(req, '', 0);
export function currentUser(req) { return unsign(cookies(req)[COOKIE])?.u || null; }

// CSRF: SameSite=Strict already blocks cross-site cookies; additionally require the
// Origin (or Referer) of mutating requests to match our own host.
export function sameOrigin(req) {
  const origin = req.headers.origin || req.headers.referer;
  if (!origin) return req.headers['x-requested-with'] === 'fetch';
  try { const u = new URL(origin); return u.host === (req.headers['x-forwarded-host'] || req.headers.host); } catch { return false; }
}
export function resetRateLimits() { failures.clear(); }
