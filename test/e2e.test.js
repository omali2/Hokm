'use strict';
/**
 * End-to-End-Test: echter HTTP/WebSocket-Server mit den festen Tischen (Speicher-Datenbank).
 * Prüft Anmeldung, Spielen über WebSocket (Sicht nur auf eigene Karten), Bots-Taste,
 * Gesperrte werden geräumt und der gemeinsame Admin-Verweis.
 */
process.env.TIME_SCALE = '0.002';
process.env.REGISTER_MAX = '1000';
process.env.STORE = 'memory';
process.env.TURN_MS = '1000000'; // mal TIME_SCALE: genug Zeit für den Test-Spieler

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const WebSocket = require('ws');
const { server, wss, rooms, store, ready, sweepBlocked } = require('../server/server');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(cond, ms = 15000, what = 'Bedingung') {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error(`Timeout: ${what}`);
    await sleep(5);
  }
}

let base;
test.before(async () => {
  await ready;
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = server.address().port;
});
test.after(async () => {
  for (const room of rooms.values()) room.table.closeAll();
  for (const ws of wss.clients) ws.terminate();
  await new Promise((r) => server.close(r));
});

function call(method, p, body, cookie) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const req = http.request(
      { host: '127.0.0.1', port: base, path: p, method, headers: { ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}), ...(cookie ? { Cookie: cookie } : {}) } },
      (res) => {
        let out = '';
        res.on('data', (d) => (out += d));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: out && res.headers['content-type'].includes('json') ? JSON.parse(out) : out, setCookie: res.headers['set-cookie'] }));
      }
    );
    req.on('error', reject);
    req.end(data);
  });
}
const PASSWORD = 'geheim-1234';
async function account(name) {
  const r = await call('POST', '/api/register', { username: name, password: PASSWORD });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const u = await store.findUserByName(name.toLocaleLowerCase('de'));
  return { cookie: r.setCookie[0].split(';')[0], id: u._id };
}

function client(cookie) {
  const ws = new WebSocket(`ws://127.0.0.1:${base}/ws`, { headers: { Cookie: cookie } });
  const c = { ws, state: null, lobby: null, errors: [], left: false, closed: null, leaks: 0, plays: 0 };
  ws.on('message', (d) => {
    const m = JSON.parse(d.toString());
    if (m.t === 'state') {
      c.state = m.s;
      // fremde Karten dürfen nie auftauchen: die Sicht enthält nur die eigene Hand
      const s = m.s;
      if (s.hand.length > 13) c.leaks++;
      if (JSON.stringify(s).includes('"rest"')) c.leaks++;
      // einfacher Spieler: Trumpf wählen und die erste erlaubte Karte spielen
      if (s.phase === 'chooseTrump' && s.toAct === s.me) ws.send(JSON.stringify({ t: 'trump', suit: 2 }));
      if (s.phase === 'play' && s.toAct === s.me && s.legal.length) {
        c.plays++;
        ws.send(JSON.stringify({ t: 'play', card: s.legal[0] }));
      }
    }
    if (m.t === 'lobby') c.lobby = m.tables;
    if (m.t === 'error') c.errors.push(m);
    if (m.t === 'left') { c.left = true; c.state = null; }
  });
  ws.on('close', (code) => { c.closed = code; });
  c.send = (o) => ws.send(JSON.stringify(o));
  c.open = new Promise((r) => ws.on('open', r));
  return c;
}

test('Ohne Anmeldung kein WebSocket, Admin leitet zu Baccarat um', async () => {
  const r = await call('GET', '/admin');
  assert.equal(r.status, 302);
  assert.equal(r.headers.location, '/admin');
  const me = await call('GET', '/api/me');
  assert.equal(me.status, 401);
  await assert.rejects(new Promise((res, rej) => {
    const w = new WebSocket(`ws://127.0.0.1:${base}/ws`);
    w.on('open', res); w.on('error', rej);
  }));
});

test('Registrieren, Hinsetzen, ein Spiel über WebSocket und Aufstehen', async () => {
  const a = await account('Anna');
  const c = client(a.cookie);
  await c.open;
  await waitFor(() => c.lobby, 3000, 'Lobby');
  assert.equal(c.lobby.length, 6);
  c.send({ t: 'join', table: 'tisch-1' });
  await waitFor(() => c.state && c.state.phase !== 'idle', 5000, 'Hand beginnt');
  assert.equal(c.state.seats.filter((s) => s && s.bot).length, 3);
  await waitFor(() => c.plays >= 10, 20000, 'Karten gespielt');
  assert.equal(c.leaks, 0);
  assert.deepEqual(c.errors, []);
  c.send({ t: 'leave' });
  await waitFor(() => c.left, 3000, 'Aufstehen');
  assert.ok(rooms.get('tisch-1').table.seats.every((s) => !s), 'Tisch ist leer');
  c.ws.close();
});

test('Mit/ohne Bots über die Lobby; zweiter Mensch sperrt die Umschaltung', async () => {
  const a = await account('Bea');
  const b = await account('Carl');
  const ca = client(a.cookie), cb = client(b.cookie);
  await ca.open; await cb.open;
  await waitFor(() => ca.lobby && cb.lobby);
  ca.send({ t: 'bots', table: 'tisch-2', on: false });
  await waitFor(() => rooms.get('tisch-2').table.botsOn === false, 3000, 'Bots aus');
  ca.send({ t: 'join', table: 'tisch-2' });
  await waitFor(() => ca.state, 3000, 'Sitz');
  assert.equal(ca.state.seats.filter((s) => s && s.bot).length, 0);
  cb.send({ t: 'join', table: 'tisch-2' });
  await waitFor(() => cb.state, 3000, 'zweiter Sitz');
  ca.send({ t: 'bots', on: true });
  await waitFor(() => ca.errors.length, 3000, 'Fehler');
  assert.equal(ca.errors[0].k, 'err.botsOthers');
  ca.send({ t: 'leave' }); cb.send({ t: 'leave' });
  await waitFor(() => ca.left && cb.left);
  ca.ws.close(); cb.ws.close();
});

test('Gesperrtes Konto wird vom Tisch geräumt und getrennt', async () => {
  const a = await account('Dora');
  const c = client(a.cookie);
  await c.open;
  await waitFor(() => c.lobby);
  c.send({ t: 'join', table: 'tisch-3' });
  await waitFor(() => c.state, 3000, 'Sitz');
  await store.setBlocked(a.id, true);
  await sweepBlocked();
  await waitFor(() => c.closed === 4003, 3000, 'getrennt');
  assert.ok(rooms.get('tisch-3').table.seats.every((s) => !s));
  const me = await call('GET', '/api/me', undefined, a.cookie);
  assert.equal(me.status, 401);
  const login = await call('POST', '/api/login', { username: 'Dora', password: PASSWORD });
  assert.equal(login.status, 403);
});
