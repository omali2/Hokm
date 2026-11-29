'use strict';
/**
 * Hokm (persisches Stichspiel, 2 gegen 2): HTTP-Server (statische Dateien) und WebSocket-Server
 * mit festen Tischen. Keine Datenbank, keine Konten: Spieler wählen nur einen Namen.
 * Start: npm start  →  http://localhost:3000
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { Table } = require('./hokm');
const { handleFeedback } = require('./feedback');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json; charset=utf-8',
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

// ------------------------------------------------------------ Spieler (ohne Konten)

// Hinter einem Proxy (nginx/Apache): X-Forwarded-Host für den Herkunfts-Check zulassen
const TRUST_PROXY = process.env.TRUST_PROXY === '1';

// Jeder Browser erzeugt sich eine zufällige Spieler-ID (localStorage) und wählt einen Namen.
// Die ID erkennt den Spieler nach einem Verbindungsabbruch wieder; sie wird nie an andere geschickt.
const PID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const NAME_RE = /^[\p{L}\p{N} _.-]{2,16}$/u;

/** Spieler aus der WebSocket-Adresse (?pid=…&name=…) oder null */
function playerFromUrl(u) {
  const pid = String(u.searchParams.get('pid') || '');
  const name = String(u.searchParams.get('name') || '').normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!PID_RE.test(pid) || !NAME_RE.test(name)) return null;
  return { id: pid, username: name };
}

// ------------------------------------------------------------ HTTP (statisch + Feedback)

function clientIp(req) {
  if (TRUST_PROXY) {
    // Der Proxy hängt die Adresse des Besuchers hinten an; vorne kann der Besucher selbst etwas eintragen
    const parts = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  return req.socket.remoteAddress || '?';
}

/** Kommt die Anfrage von unserer eigenen Seite? (ohne Origin-Kopf: kein Browser, erlaubt) */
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

const server = http.createServer((req, res) => {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    res.writeHead(400).end('Bad request');
    return;
  }
  if (urlPath === '/api/feedback') {
    handleFeedback(req, res, { ip: clientIp(req), sameOrigin: sameOrigin(req) }).catch((e) => {
      console.error('Feedback-Fehler', e.message);
      if (!res.headersSent) res.writeHead(500).end();
    });
    return;
  }
  if (urlPath === '/') urlPath = '/index.html';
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

/** Sitz einer Person: höchstens einer, die Spieler-ID dient als Kennung. */
function findSeat(userId) {
  for (const room of rooms.values()) {
    const seat = room.table.seatByUid(userId);
    if (seat >= 0) return { room, seat };
  }
  return null;
}

function rejectUpgrade(socket, status, text) {
  socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  socket.destroy();
}

server.on('upgrade', (req, socket, head) => {
  socket.on('error', () => {});
  let u;
  try {
    u = new URL(req.url, 'http://x');
  } catch {
    return rejectUpgrade(socket, 400, 'Bad Request');
  }
  if (u.pathname !== '/ws') return rejectUpgrade(socket, 404, 'Not Found');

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

  const player = playerFromUrl(u);
  if (!player) return rejectUpgrade(socket, 400, 'Bad Request');
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.user = player;
    wss.emit('connection', ws, req);
  });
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
  server.listen(PORT, () => {
    console.log(`Hokm läuft auf http://localhost:${PORT}`);
  });
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

module.exports = { server, wss, rooms };
