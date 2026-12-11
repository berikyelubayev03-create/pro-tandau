import crypto from 'node:crypto';

const COOKIE = 'pt_admin';
const TTL_MS = 8 * 60 * 60 * 1000; // 8 сағат

function sign(data, secret) {
  return crypto.createHmac('sha256', secret).update(data).digest('base64url');
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

/** Құпиясөзді уақытқа тәуелсіз салыстыру (екеуінің де хэшін салыстырамыз) */
export function checkPassword(input, expected) {
  if (!expected || typeof input !== 'string') return false;
  const h = (s) => crypto.createHash('sha256').update(s).digest();
  return crypto.timingSafeEqual(h(input), h(expected));
}

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function createAuth({ secret, secure }) {
  function issue(res) {
    const payload = Buffer.from(JSON.stringify({ exp: Date.now() + TTL_MS, n: crypto.randomBytes(8).toString('hex') })).toString('base64url');
    const value = `${payload}.${sign(payload, secret)}`;
    res.cookie(COOKIE, value, {
      httpOnly: true, sameSite: 'strict', secure, maxAge: TTL_MS, path: '/api/admin',
    });
  }

  function clear(res) {
    res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'strict', secure, path: '/api/admin' });
  }

  function isAuthed(req) {
    const raw = parseCookies(req.headers.cookie)[COOKIE];
    if (!raw) return false;
    const [payload, sig] = raw.split('.');
    if (!payload || !sig || !safeEqual(sig, sign(payload, secret))) return false;
    try {
      const { exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
      return typeof exp === 'number' && exp > Date.now();
    } catch {
      return false;
    }
  }

  function requireAdmin(req, res, next) {
    if (!isAuthed(req)) return res.status(401).json({ error: 'unauthorized' });
    next();
  }

  return { issue, clear, isAuthed, requireAdmin };
}
