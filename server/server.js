'use strict';
/**
 * Hokm (persisches Stichspiel, 2 gegen 2): HTTP-Server (statische Dateien + Anmelde-API) und
 * WebSocket-Server mit festen Tischen. Konten, Sitzungs-Cookie und Datenbank teilt das Spiel mit
 * Baccarat und Poker (gleiche MongoDB, Cookie cdf_session). Admin-Bereich: /admin von Baccarat.
 * Start: npm start  →  http://localhost:3000
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { Table } = require('./hokm');
const auth = require('./auth');
const { createStoreFromEnv } = require('./store');

const PORT = Number(process.env.PORT) || 3000;
// Der Admin-Bereich ist der von Baccarat; hier wird nur dorthin weitergeleitet.
const ADMIN_URL = process.env.ADMIN_URL ?? '/admin';
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

const TABLE_DEFS = [
  { id: 'anfaenger', name: 'Beginner table', kind: 'beginner', turnMs: 60000 },
  { id: 'tisch-1', name: 'Table 1', kind: 'normal', turnMs: 30000 },
  { id: 'tisch-2', name: 'Table 2', kind: 'normal', turnMs: 30000 },
  { id: 'tisch-3', name: 'Table 3', kind: 'normal', turnMs: 30000 },
  // Duell: zwei Spieler, jeder ist sein eigenes Team
  { id: 'duell-1', name: 'Duel 1', kind: 'duel', players: 2, turnMs: 30000 },
  { id: 'duell-2', name: 'Duel 2', kind: 'duel', players: 2, turnMs: 30000 },
];

// ------------------------------------------------------------ Konten (HTTP-API)

const store = createStoreFromEnv();
const ready = store.init();
ready.catch((e) => console.error('Datenbank nicht erreichbar:', e.message));

const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const loginLimiter = auth.createLimiter({ max: 8, windowMs: 10 * 60 * 1000 });
const loginIpLimiter = auth.createLimiter({ max: 40, windowMs: 10 * 60 * 1000 });
const registerLimiter = auth.createLimiter({ max: Number(process.env.REGISTER_MAX) || 5, windowMs: 60 * 60 * 1000 });

function clientIp(req) {
  if (TRUST_PROXY) {
    // nginx hängt die Adresse des Besuchers hinten an; vorne kann der Besucher selbst etwas eintragen
    const parts = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  return req.socket.remoteAddress || '?';
}

function isSecure(req) {
  if (req.socket.encrypted) return true;
  return TRUST_PROXY && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
}

function json(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return reject(new Error('type'));
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 4096) {
        reject(new Error('size'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(v && typeof v === 'object' ? v : {});
      } catch {
        reject(new Error('json'));
      }
    });
    req.on('error', reject);
  });
}


/** Sitzung aus dem Cookie: { user, tokenHash } oder null */
async function sessionFromRequest(req) {
  const token = auth.parseCookies(req.headers.cookie)[auth.COOKIE_NAME];
  if (!token || token.length > 100) return null;
  const tokenHash = auth.hashToken(token);
  const s = await store.findSession(tokenHash);
  if (!s) return null;
  const u = await store.findUserById(s.userId);
  return u && !u.blocked ? { user: { id: u._id, username: u.username }, tokenHash } : null;
}

async function startSession(req, res, userId, publicUser) {
  const token = auth.newToken();
  const now = Date.now();
  await store.createSession({
    _id: auth.hashToken(token),
    userId,
    createdAt: new Date(now),
    expiresAt: new Date(now + auth.SESSION_DAYS * 24 * 3600 * 1000),
  });
  json(res, 200, { user: publicUser }, { 'Set-Cookie': auth.sessionCookie(token, { secure: isSecure(req) }) });
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const host = new URL(origin).host;
    return host === req.headers.host || (TRUST_PROXY && host === String(req.headers['x-forwarded-host'] || '').split(',')[0].trim());
  } catch {
    return false;
  }
}

async function handleApi(req, res, pathname) {
  if (pathname.startsWith('/api/admin/')) return json(res, 404, { error: 'Admin-Bereich: ' + ADMIN_URL });
  if (req.method === 'GET' && pathname === '/api/me') {
    const s = await sessionFromRequest(req);
    return s ? json(res, 200, { user: { username: s.user.username } }) : json(res, 401, { error: 'Nicht angemeldet.', k: 'err.notAuth' });
  }
  if (req.method !== 'POST') return json(res, 405, { error: 'Methode nicht erlaubt.', k: 'err.method' }, { Allow: 'GET, POST' });

  if (pathname === '/api/logout') {
    const s = await sessionFromRequest(req);
    if (s) {
      await store.deleteSession(s.tokenHash);
      leaveAllTables(s.user.id);
    }
    return json(res, 200, { ok: true }, { 'Set-Cookie': auth.clearCookie(isSecure(req)) });
  }

  if (pathname !== '/api/login' && pathname !== '/api/register') return json(res, 404, { error: 'Nicht gefunden.', k: 'err.notFound' });

  let body;
  try {
    body = await readJson(req);
  } catch {
    return json(res, 400, { error: 'Ungültige Anfrage.', k: 'err.badRequest' });
  }
  const ip = clientIp(req);
  const tooMany = () => json(res, 429, { error: 'Zu viele Versuche. Bitte warte einige Minuten.', k: 'err.tooMany' });
  const name = auth.validateUsername(body.username);
  const password = typeof body.password === 'string' ? body.password : '';

  if (pathname === '/api/register') {
    if (!registerLimiter.hit(ip)) return tooMany();
    if (name.error) return json(res, 400, { error: name.error, k: 'err.username' });
    const pwError = auth.validatePassword(password);
    if (pwError) {
      const long = typeof password === 'string' && password.length > 128;
      const k = typeof password !== 'string' ? 'err.passwordType' : long ? 'err.passwordMax' : 'err.passwordMin';
      return json(res, 400, { error: pwError, k, p: { n: long ? 128 : 8 } });
    }
    const user = {
      _id: crypto.randomUUID(),
      username: name.name,
      usernameLower: name.lower,
      passHash: await auth.hashPassword(password),
      wallet: 0,
      createdAt: new Date(),
      lastLoginAt: new Date(),
    };
    try {
      await store.createUser(user);
    } catch (e) {
      if (e.code === 'EXISTS') return json(res, 409, { error: 'Dieser Benutzername ist schon vergeben.', k: 'err.taken' });
      throw e;
    }
    return startSession(req, res, user._id, { username: user.username });
  }

  // Anmelden
  const key = `${ip}|${name.lower || ''}`;
  if (!loginIpLimiter.hit(ip) || !loginLimiter.hit(key)) return tooMany();
  const bad = () => json(res, 401, { error: 'Benutzername oder Passwort stimmt nicht.', k: 'err.badLogin' });
  if (name.error || password.length > 128) {
    await auth.verifyAgainstDummy(password.slice(0, 128));
    return bad();
  }
  const user = await store.findUserByName(name.lower);
  if (!user) {
    await auth.verifyAgainstDummy(password);
    return bad();
  }
  if (!(await auth.verifyPassword(password, user.passHash))) return bad();
  if (user.blocked) return json(res, 403, { error: 'Dein Konto ist gesperrt.', k: 'err.blocked' });
  loginLimiter.reset(key);
  await store.touchLogin(user._id);
  return startSession(req, res, user._id, { username: user.username });
}

// ------------------------------------------------------------ HTTP (statisch)

const server = http.createServer((req, res) => {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    res.writeHead(400).end('Bad request');
    return;
  }
  if (urlPath.startsWith('/api/')) {
    ready
      .then(() => handleApi(req, res, urlPath))
      .catch((e) => {
        console.error('API-Fehler', urlPath, e.message);
        if (!res.headersSent) json(res, 503, { error: 'Der Dienst ist gerade nicht verfügbar. Bitte später nochmal versuchen.', k: 'err.unavailable' });
      });
    return;
  }
  if (urlPath === '/') urlPath = '/index.html';
  // Gemeinsamer Admin-Bereich (der des anderen Spiels): hier nur weiterleiten
  if (urlPath === '/admin' || /^\/admin\.(html|js|css)$/.test(urlPath)) {
    res.writeHead(302, { Location: ADMIN_URL }).end();
    return;
  }
  const file = path.normalize(path.join(PUBLIC_DIR, urlPath));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Nicht gefunden');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
});

// ------------------------------------------------------------------- Tische

/** @type {Map<string, {id:string, table:Table, clients:Map<number, import('ws').WebSocket>}>} */
const rooms = new Map();

function send(ws, obj) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj));
}

const lobbyList = () => [...rooms.values()].map((r) => r.table.lobbyInfo());

function broadcast(room) {
  for (const [seat, ws] of room.clients) send(ws, { t: 'state', s: room.table.view(seat) });
}

// Die Tischliste geht gebündelt an alle, die noch an keinem Tisch sitzen
let lobbyTimer = null;
function scheduleLobby() {
  if (lobbyTimer) return;
  lobbyTimer = setTimeout(() => {
    lobbyTimer = null;
    const msg = { t: 'lobby', tables: lobbyList() };
    for (const ws of wss.clients) if (!ws.ctx || !ws.ctx.room) send(ws, msg);
  }, 200);
  lobbyTimer.unref();
}

// Für Tests und Entwicklung: TIME_SCALE=0.01 beschleunigt alle Pausen und Bedenkzeiten
const ENV_SCALE = Number(process.env.TIME_SCALE) > 0 ? Number(process.env.TIME_SCALE) : undefined;

for (const def of TABLE_DEFS) {
  const room = { id: def.id, clients: new Map(), table: null };
  room.table = new Table({
    id: def.id,
    name: def.name,
    kind: def.kind,
    players: def.players,
    timeScale: ENV_SCALE,
    turnMs: Number(process.env.TURN_MS) > 0 ? Number(process.env.TURN_MS) : def.turnMs,
    onChange: () => {
      broadcast(room);
      scheduleLobby();
    },
    // Zweimal nicht gespielt: der Spieler wird vom Tisch genommen und zurück in die Lobby geschickt
    onKick: (seat) => {
      const ws = room.clients.get(seat);
      if (!ws) return;
      room.clients.delete(seat);
      ws.ctx = { room: null, seat: null };
      send(ws, { t: 'left', reason: 'idle' });
      send(ws, { t: 'lobby', tables: lobbyList() });
    },
  });
  rooms.set(def.id, room);
}

function attach(ws, room, seat) {
  const old = room.clients.get(seat);
  if (old && old !== ws) {
    old.ctx = { room: null, seat: null };
    send(old, { t: 'error', code: 'replaced', msg: 'Du spielst jetzt in einem anderen Fenster.', k: 'err.replaced' });
    old.close(4001, 'replaced');
  }
  room.clients.set(seat, ws);
  ws.ctx = { room, seat };
}

// -------------------------------------------------------------- WebSocket

const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });

/** Sitz einer Person: höchstens einer, die Konto-ID dient als Kennung. */
function findSeat(userId) {
  for (const room of rooms.values()) {
    const seat = room.table.seatByUid(userId);
    if (seat >= 0) return { room, seat };
  }
  return null;
}

function leaveAllTables(userId) {
  const found = findSeat(userId);
  if (!found) return;
  const { room, seat } = found;
  const ws = room.clients.get(seat);
  room.clients.delete(seat);
  if (ws) {
    ws.ctx = { room: null, seat: null };
    send(ws, { t: 'left', reason: 'left' });
  }
  room.table.leave(seat);
  scheduleLobby();
}

function rejectUpgrade(socket, status, text) {
  socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  socket.destroy();
}

server.on('upgrade', (req, socket, head) => {
  socket.on('error', () => {});
  let pathname;
  try {
    pathname = new URL(req.url, 'http://x').pathname;
  } catch {
    return rejectUpgrade(socket, 400, 'Bad Request');
  }
  if (pathname !== '/ws') return rejectUpgrade(socket, 404, 'Not Found');

  // Schutz vor fremden Webseiten: Der Browser schickt die Herkunft mit, sie muss zu unserem Host passen
  const origin = req.headers.origin;
  if (origin) {
    let originHost = '';
    try {
      originHost = new URL(origin).host;
    } catch {}
    const hosts = [req.headers.host, TRUST_PROXY ? req.headers['x-forwarded-host'] : null].filter(Boolean);
    if (!hosts.includes(originHost)) return rejectUpgrade(socket, 403, 'Forbidden');
  }

  ready
    .then(() => sessionFromRequest(req))
    .then((session) => {
      if (!session) return rejectUpgrade(socket, 401, 'Unauthorized');
      wss.handleUpgrade(req, socket, head, (ws) => {
        ws.user = session.user;
        wss.emit('connection', ws, req);
      });
    })
    .catch(() => rejectUpgrade(socket, 503, 'Service Unavailable'));
});
wss.on('connection', (ws) => {
  ws.ctx = { room: null, seat: null };
  ws.isAlive = true;
  ws.msgCount = 0;
  ws.on('pong', () => (ws.isAlive = true));
  ws.on('error', () => {});

  // Wer schon an einem Tisch sitzt (anderes Fenster, Verbindung abgerissen), kehrt automatisch dorthin zurück
  const found = findSeat(ws.user.id);
  if (found) {
    attach(ws, found.room, found.seat);
    send(ws, { t: 'joined', table: found.room.id, seat: found.seat });
    found.room.table.setConnected(found.seat, true);
    broadcast(found.room);
  } else {
    send(ws, { t: 'lobby', tables: lobbyList() });
  }

  const rate = setInterval(() => (ws.msgCount = 0), 1000);

  ws.on('message', (buf) => {
    if (++ws.msgCount > 20) return; // Flood-Schutz
    let m;
    try {
      m = JSON.parse(buf.toString());
    } catch {
      return;
    }
    if (!m || typeof m.t !== 'string') return;
    try {
      handle(ws, m);
    } catch (e) {
      console.error('Fehler bei Nachricht', m.t, e);
      send(ws, { t: 'error', msg: 'Interner Fehler.', k: 'err.internal' });
    }
  });

  ws.on('close', () => {
    clearInterval(rate);
    const { room, seat } = ws.ctx;
    if (!room || seat == null) return;
    if (room.clients.get(seat) === ws) {
      room.clients.delete(seat);
      if (room.table.seatByUid(ws.user.id) === seat) room.table.setConnected(seat, false);
    }
    scheduleLobby();
  });
});

function fail(ws, err) {
  send(ws, { t: 'error', msg: err.k, k: err.k, p: err.p });
}

function handle(ws, m) {
  const { room, seat } = ws.ctx;

  switch (m.t) {
    case 'bots': {
      // Aus der Lobby oder vom eigenen Platz aus: mit oder ohne Bots (nur wenn sonst kein Mensch am Tisch sitzt)
      const r = room || rooms.get(String(m.table || ''));
      if (!r) return send(ws, { t: 'error', code: 'notable', msg: 'Diesen Tisch gibt es nicht.', k: 'err.noTable' });
      const err = r.table.setBotsOn(m.on === true, ws.user.id);
      if (err) return fail(ws, err);
      scheduleLobby();
      return;
    }
    case 'join': {
      if (room) return;
      const r = rooms.get(String(m.table || ''));
      if (!r) return send(ws, { t: 'error', code: 'notable', msg: 'Diesen Tisch gibt es nicht.', k: 'err.noTable' });
      const res = r.table.addHuman(ws.user.username, ws.user.id);
      if (res.k) {
        send(ws, { t: 'lobby', tables: lobbyList() });
        return fail(ws, res);
      }
      attach(ws, r, res.seat);
      send(ws, { t: 'joined', table: r.id, seat: res.seat });
      broadcast(r);
      scheduleLobby();
      return;
    }
    default:
  }

  if (!room || seat == null) return;

  switch (m.t) {
    case 'trump': {
      const err = room.table.chooseTrump(seat, Number(m.suit));
      if (err) fail(ws, err);
      return;
    }
    case 'play': {
      const err = room.table.play(seat, Number(m.card));
      if (err) fail(ws, err);
      return;
    }
    case 'leave': {
      room.clients.delete(seat);
      ws.ctx = { room: null, seat: null };
      room.table.leave(seat);
      send(ws, { t: 'left', reason: 'left' });
      send(ws, { t: 'lobby', tables: lobbyList() });
      scheduleLobby();
      return;
    }
    default:
  }
}

/** Gesperrtes oder gelöschtes Konto (der Admin arbeitet bei Baccarat, gleiche Datenbank): Platz räumen, Verbindungen schließen. */
function kickUser(uid) {
  leaveAllTables(uid);
  for (const ws of wss.clients) if (ws.user && ws.user.id === uid) ws.close(4003, 'blocked');
}

async function sweepBlocked() {
  const ids = new Set();
  for (const ws of wss.clients) if (ws.user) ids.add(ws.user.id);
  for (const r of rooms.values()) for (const s of r.table.seats) if (s && !s.bot && s.uid) ids.add(s.uid);
  for (const id of ids) {
    let u;
    try {
      u = await store.findUserById(id);
    } catch {
      continue; // Datenbank gerade nicht erreichbar: nichts tun
    }
    if (!u || u.blocked) kickUser(id);
  }
}
setInterval(() => sweepBlocked().catch(() => {}), 15 * 1000).unref();

// Tote Verbindungen erkennen
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 30 * 1000).unref();

function shutdown() {
  for (const r of rooms.values()) r.table.closeAll();
  process.exit(0);
}

if (require.main === module) {
  // Ohne Datenbank gibt es keine Anmeldung: lieber sofort mit klarer Meldung beenden als halb laufen
  ready.then(
    () => {
      server.listen(PORT, () => {
        console.log(`Hokm läuft auf http://localhost:${PORT} (Konten: ${store.kind})`);
      });
      process.on('SIGTERM', shutdown);
      process.on('SIGINT', shutdown);
    },
    () => {
      console.error('Start abgebrochen: MongoDB ist nicht erreichbar (MONGODB_URI prüfen, "node scripts/check-db.js" ausführen).');
      process.exit(1);
    }
  );
}

module.exports = { server, wss, rooms, store, ready, sweepBlocked };
