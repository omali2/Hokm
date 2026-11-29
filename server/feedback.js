'use strict';
/**
 * Feedback der Spieler (Testphase/Play Store): POST /api/feedback mit JSON
 * { text, contact?, name?, lang? }. Jede Nachricht wird als eine JSON-Zeile an eine Datei
 * angehängt (Standard data/feedback.jsonl, sonst FEEDBACK_FILE). Keine IP-Adressen speichern.
 * Lesen: npm run feedback
 */
const fs = require('fs');
const path = require('path');

const FILE = process.env.FEEDBACK_FILE || path.join(__dirname, '..', 'data', 'feedback.jsonl');
const TEXT_MAX = 2000;
const CONTACT_MAX = 120;
const FILE_MAX = 5 * 1024 * 1024; // Schutz vor vollgeschriebener Platte
const PER_IP = { max: 5, windowMs: 60 * 60 * 1000 };
const ALL = { max: 200, windowMs: 60 * 60 * 1000 };

/** Zählt Versuche pro Schlüssel in einem Zeitfenster (nur im Arbeitsspeicher). */
function limiter({ max, windowMs }) {
  const hits = new Map();
  setInterval(() => {
    const t = Date.now();
    for (const [k, v] of hits) if (v.resetAt <= t) hits.delete(k);
  }, 60 * 1000).unref();
  return (key) => {
    const t = Date.now();
    let v = hits.get(key);
    if (!v || v.resetAt <= t) hits.set(key, (v = { count: 0, resetAt: t + windowMs }));
    return ++v.count <= max;
  };
}
const perIp = limiter(PER_IP);
const overall = limiter(ALL);

const clean = (v, max) =>
  String(v ?? '')
    .normalize('NFC')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
    .trim()
    .slice(0, max);

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 8192) {
        reject(Object.assign(new Error('zu groß'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

/**
 * Bearbeitet POST /api/feedback. `ip` nur für die Ratenbegrenzung (wird nicht gespeichert),
 * `sameOrigin` schützt davor, dass fremde Webseiten im Namen von Besuchern Feedback schicken.
 */
async function handleFeedback(req, res, { ip, sameOrigin }) {
  if (req.method !== 'POST') return json(res, 405, { k: 'err.badRequest' });
  if (!sameOrigin) return json(res, 403, { k: 'err.badRequest' });
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return json(res, 415, { k: 'err.badRequest' });
  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch (e) {
    return json(res, e.status || 400, { k: 'err.badRequest' });
  }
  const text = clean(body && body.text, TEXT_MAX);
  if (text.length < 3) return json(res, 400, { k: 'err.feedbackEmpty' });
  if (!perIp(ip) || !overall('all')) return json(res, 429, { k: 'err.feedbackTooMany' });
  const entry = {
    at: new Date().toISOString(),
    name: clean(body.name, 16) || undefined,
    contact: clean(body.contact, CONTACT_MAX) || undefined,
    lang: /^(de|en|fa)$/.test(body.lang) ? body.lang : undefined,
    text,
  };
  try {
    await fs.promises.mkdir(path.dirname(FILE), { recursive: true });
    const st = await fs.promises.stat(FILE).catch(() => null);
    if (st && st.size > FILE_MAX) return json(res, 507, { k: 'err.generic' });
    await fs.promises.appendFile(FILE, JSON.stringify(entry) + '\n', { mode: 0o600 });
  } catch (e) {
    console.error('Feedback konnte nicht gespeichert werden:', e.message);
    return json(res, 500, { k: 'err.generic' });
  }
  return json(res, 200, { ok: true });
}

module.exports = { handleFeedback, FEEDBACK_FILE: FILE };
