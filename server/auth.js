'use strict';
/**
 * Anmeldung: Regeln für Namen und Passwörter, Passwort-Hash (scrypt aus Node, keine
 * zusätzliche Bibliothek), Sitzungs-Token, Cookies und eine einfache Ratenbegrenzung.
 */
const crypto = require('crypto');

const USERNAME_RE = /^[\p{L}\p{N}_.-]{3,16}$/u;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;
const SESSION_DAYS = 30;
// Gemeinsame Anmeldung mit Baccarat: Standard cdf_session wie Baccarat (dieselbe Datenbank)
const COOKIE_NAME = process.env.COOKIE_NAME || 'cdf_session';

// scrypt-Parameter (N=2^15, r=8, p=1: etwa 100 ms pro Prüfung)
const SCRYPT = { N: 32768, r: 8, p: 1, keylen: 64, maxmem: 64 * 1024 * 1024 };

function validateUsername(raw) {
  const name = String(raw ?? '').normalize('NFC').trim();
  if (!USERNAME_RE.test(name)) {
    return { error: 'Der Benutzername braucht 3 bis 16 Zeichen: Buchstaben, Ziffern, _ . -' };
  }
  return { name, lower: name.toLocaleLowerCase('de') };
}

function validatePassword(pw) {
  if (typeof pw !== 'string') return 'Bitte ein Passwort eingeben.';
  if (pw.length < PASSWORD_MIN) return `Das Passwort braucht mindestens ${PASSWORD_MIN} Zeichen.`;
  if (pw.length > PASSWORD_MAX) return `Das Passwort darf höchstens ${PASSWORD_MAX} Zeichen haben.`;
  return null;
}

const scrypt = (pw, salt, p = SCRYPT) =>
  new Promise((resolve, reject) =>
    crypto.scrypt(pw, salt, p.keylen, { N: p.N, r: p.r, p: p.p, maxmem: p.maxmem }, (e, k) => (e ? reject(e) : resolve(k)))
  );

/** Format: scrypt$N$r$p$salt(base64)$hash(base64). Die Parameter stehen mit drin, damit sie später änderbar sind. */
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$');
}

// Für unbekannte Benutzer wird trotzdem gerechnet, damit man an der Antwortzeit nicht erkennt, ob ein Name existiert
const DUMMY_HASH = hashPassword('dummy-password-for-timing');

async function verifyPassword(pw, stored) {
  try {
    const [kind, N, r, p, saltB64, hashB64] = String(stored).split('$');
    if (kind !== 'scrypt') return false;
    const expected = Buffer.from(hashB64, 'base64');
    const key = await scrypt(pw, Buffer.from(saltB64, 'base64'), {
      N: Number(N), r: Number(r), p: Number(p), keylen: expected.length, maxmem: SCRYPT.maxmem,
    });
    return key.length === expected.length && crypto.timingSafeEqual(key, expected);
  } catch {
    return false;
  }
}

async function verifyAgainstDummy(pw) {
  await verifyPassword(pw, await DUMMY_HASH);
  return false;
}

// ----------------------------------------------------------------- Sitzungen

const newToken = () => crypto.randomBytes(32).toString('base64url');
/** In der Datenbank liegt nur der Hash des Tokens, nie das Token selbst. */
const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function sessionCookie(token, { secure, maxAgeSeconds = SESSION_DAYS * 24 * 3600 }) {
  const parts = [`${COOKIE_NAME}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

const clearCookie = (secure) => sessionCookie('', { secure, maxAgeSeconds: 0 });

// -------------------------------------------------------- Ratenbegrenzung

/** Zählt Versuche pro Schlüssel in einem Zeitfenster (im Arbeitsspeicher, pro Server-Prozess). */
function createLimiter({ max, windowMs, now = Date.now }) {
  const hits = new Map();
  const timer = setInterval(() => {
    const t = now();
    for (const [k, v] of hits) if (v.resetAt <= t) hits.delete(k);
  }, 60 * 1000);
  timer.unref();
  return {
    /** Zählt einen Versuch. Gibt true zurück, wenn er noch erlaubt ist. */
    hit(key) {
      const t = now();
      let v = hits.get(key);
      if (!v || v.resetAt <= t) {
        v = { count: 0, resetAt: t + windowMs };
        hits.set(key, v);
      }
      v.count++;
      return v.count <= max;
    },
    reset(key) {
      hits.delete(key);
    },
  };
}

module.exports = {
  COOKIE_NAME,
  SESSION_DAYS,
  validateUsername,
  validatePassword,
  hashPassword,
  verifyPassword,
  verifyAgainstDummy,
  newToken,
  hashToken,
  parseCookies,
  sessionCookie,
  clearCookie,
  createLimiter,
};
