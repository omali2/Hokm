'use strict';
/**
 * End-to-End-Test: echter HTTP/WebSocket-Server mit den festen Tischen (ohne Datenbank, ohne Konten).
 * Prüft Name/Spieler-ID beim Verbinden, Spielen über WebSocket (Sicht nur auf eigene Karten),
 * Bots-Taste und die Rückkehr an den Platz nach einem Verbindungsabbruch.
 */
process.env.TIME_SCALE = '0.002';
process.env.TURN_MS = '1000000'; // mal TIME_SCALE: genug Zeit für den Test-Spieler
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const FB_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hokm-fb-'));
process.env.FEEDBACK_FILE = path.join(FB_DIR, 'feedback.jsonl');

const test = require('node:test');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const crypto = require('node:crypto');
const { server, wss, rooms } = require('../server/server');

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
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = server.address().port;
});
test.after(async () => {
  for (const room of rooms.values()) room.table.closeAll();
  for (const ws of wss.clients) ws.terminate();
  await new Promise((r) => server.close(r));
  fs.rmSync(FB_DIR, { recursive: true, force: true });
});

const newPid = () => crypto.randomBytes(18).toString('base64url');
const wsUrl = (name, pid) => `ws://127.0.0.1:${base}/ws?pid=${encodeURIComponent(pid)}&name=${encodeURIComponent(name)}`;

function get(p) {
  return fetch(`http://127.0.0.1:${base}${p}`, { redirect: 'manual' });
}

function client(name, pid = newPid()) {
  const ws = new WebSocket(wsUrl(name, pid));
  const c = { ws, pid, state: null, lobby: null, errors: [], left: false, closed: null, leaks: 0, plays: 0 };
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

const rejected = (u) =>
  new Promise((res, rej) => {
    const w = new WebSocket(u);
    w.on('open', () => rej(new Error('verbunden')));
    w.on('error', res);
  });

test('Statische Seite, keine API, WebSocket nur mit gültigem Namen und Spieler-ID', async () => {
  assert.equal((await get('/')).status, 200);
  assert.equal((await get('/api/me')).status, 404);
  // Play Store (Trusted Web Activity): Asset Links und Datenschutzseite müssen erreichbar sein
  const al = await get('/.well-known/assetlinks.json');
  assert.equal(al.status, 200);
  assert.match(al.headers.get('content-type'), /application\/json/);
  assert.equal((await al.json())[0].target.namespace, 'android_app');
  assert.equal((await get('/datenschutz.html')).status, 200);
  assert.equal((await get('/manifest.webmanifest')).status, 200);
  await rejected(`ws://127.0.0.1:${base}/ws`);
  await rejected(wsUrl('A', newPid())); // Name zu kurz
  await rejected(wsUrl('Anna', 'kurz')); // ID zu kurz
  await rejected(wsUrl('<b>x</b>', newPid())); // Zeichen nicht erlaubt
});

test('Hinsetzen, ein Spiel über WebSocket und Aufstehen', async () => {
  const c = client('Anna');
  await c.open;
  await waitFor(() => c.lobby, 3000, 'Lobby');
  assert.equal(c.lobby.length, 6);
  c.send({ t: 'join', table: 'tisch-1' });
  await waitFor(() => c.state && c.state.phase !== 'idle', 5000, 'Hand beginnt');
  assert.equal(c.state.seats.filter((s) => s && s.bot).length, 3);
  assert.equal(c.state.seats[c.state.me].name, 'Anna');
  assert.ok(!JSON.stringify(c.state).includes(c.pid), 'Spieler-ID wird nicht verschickt');
  await waitFor(() => c.plays >= 10, 20000, 'Karten gespielt');
  assert.equal(c.leaks, 0);
  assert.deepEqual(c.errors, []);
  c.send({ t: 'leave' });
  await waitFor(() => c.left, 3000, 'Aufstehen');
  assert.ok(rooms.get('tisch-1').table.seats.every((s) => !s), 'Tisch ist leer');
  c.ws.close();
});

test('Mit/ohne Bots über die Lobby; zweiter Mensch sperrt die Umschaltung', async () => {
  const ca = client('Bea'), cb = client('Carl');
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

test('Gleiche Spieler-ID kommt nach Verbindungsabbruch an den Platz zurück', async () => {
  const pid = newPid();
  const c1 = client('Dora', pid);
  await c1.open;
  await waitFor(() => c1.lobby);
  c1.send({ t: 'join', table: 'tisch-3' });
  await waitFor(() => c1.state, 3000, 'Sitz');
  const seat = c1.state.me;
  c1.ws.close();
  await waitFor(() => c1.closed != null, 3000, 'getrennt');
  const c2 = client('Dora', pid);
  await c2.open;
  await waitFor(() => c2.state, 3000, 'zurück am Platz');
  assert.equal(c2.state.me, seat);
  c2.send({ t: 'leave' });
  await waitFor(() => c2.left, 3000, 'Aufstehen');
  c2.ws.close();
});

test('Feedback: wird als JSON-Zeile gespeichert, ohne IP; leer, fremde Herkunft und Flut werden abgelehnt', async () => {
  const post = (body, headers = {}) =>
    fetch(`http://127.0.0.1:${base}/api/feedback`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  assert.equal((await post({ text: '  ' })).status, 400);
  assert.equal((await post({ text: 'Hallo' }, { Origin: 'https://boese.example' })).status, 403);
  assert.equal((await fetch(`http://127.0.0.1:${base}/api/feedback`)).status, 405);
  const ok = await post({ text: 'Trumpf-Anzeige ist super', contact: 'tester@example.org', name: 'Anna', lang: 'de' });
  assert.equal(ok.status, 200);
  const lines = fs.readFileSync(process.env.FEEDBACK_FILE, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, 'Trumpf-Anzeige ist super');
  assert.equal(lines[0].contact, 'tester@example.org');
  assert.ok(!JSON.stringify(lines[0]).includes('127.0.0.1'), 'keine IP gespeichert');
  // höchstens 5 pro Stunde und Adresse
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await post({ text: 'Nachricht ' + i })).status);
  assert.deepEqual(codes, [200, 200, 200, 200, 429]);
});
