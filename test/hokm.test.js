'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('../server/hokm.js');
const { Table, suitOf, rankOf, trickWinner, legalCards } = H;

const card = (suit, rank) => suit * 13 + rank - 2; // Rang 2..14

test('Stichgewinner: Trumpf schlägt, sonst höchste Karte der Anspielfarbe', () => {
  // Trumpf = Herz (2)
  const t1 = [{ seat: 0, card: card(0, 10) }, { seat: 1, card: card(0, 14) }, { seat: 2, card: card(1, 14) }, { seat: 3, card: card(0, 3) }];
  assert.strictEqual(trickWinner(t1, 2), 1);
  const t2 = [{ seat: 0, card: card(0, 10) }, { seat: 1, card: card(2, 2) }, { seat: 2, card: card(0, 14) }, { seat: 3, card: card(2, 5) }];
  assert.strictEqual(trickWinner(t2, 2), 3);
});

test('Farbe bedienen ist Pflicht, sonst alles erlaubt', () => {
  const hand = [card(0, 5), card(1, 7), card(1, 9)];
  assert.deepStrictEqual(legalCards(hand, [{ seat: 0, card: card(1, 2) }]).sort(), [card(1, 7), card(1, 9)].sort());
  assert.strictEqual(legalCards(hand, [{ seat: 0, card: card(3, 2) }]).length, 3);
  assert.strictEqual(legalCards(hand, []).length, 3);
});

function fresh(opts) {
  return new Table(Object.assign({ timeScale: 0.001, id: 'x' }, opts));
}
const wait = ms => new Promise(r => setTimeout(r, ms));

test('Mensch setzt sich: Bots füllen auf, Hand startet mit 5 Karten und Hakem wählt Trumpf', async () => {
  const t = fresh({ timeScale: 1 });
  const r = t.addHuman('Ali', 'u1');
  assert.strictEqual(r.seat, 0);
  assert.strictEqual(t.seats.filter(s => s && s.bot).length, 3);
  t.begin();
  assert.strictEqual(t.phase, 'chooseTrump');
  for (let i = 0; i < 4; i++) assert.strictEqual(t.hands[i].length, 5);
  const v = t.view(0);
  assert.strictEqual(v.hand.length, 5);
  assert.strictEqual(JSON.stringify(v).includes(JSON.stringify(t.hands[1])), false);
  t.closeAll();
});

test('Trumpfwahl: nur der Hakem, dann 13 Karten für alle', () => {
  const t = fresh({ timeScale: 1 });
  t.addHuman('Ali', 'u1');
  t.begin();
  const hk = t.hakem;
  assert.ok(t.chooseTrump((hk + 1) % 4, 1).k);
  assert.ok(t.chooseTrump(hk, 9).k);
  assert.strictEqual(t.chooseTrump(hk, 2), null);
  for (let i = 0; i < 4; i++) assert.strictEqual(t.hands[i].length, 13);
  assert.strictEqual(t.toAct, hk);
  assert.strictEqual(t.phase, 'play');
  t.closeAll();
});

test('Zug außer der Reihe und Regelverstoß werden abgelehnt', () => {
  const t = fresh({ timeScale: 1 });
  t.addHuman('Ali', 'u1');
  t.begin();
  t.chooseTrump(t.hakem, 0);
  const other = (t.hakem + 1) % 4;
  assert.ok(t.play(other, t.hands[other][0]).k);
  const lead = t.hakem;
  assert.ok(t.play(lead, 99).k);
  t.play(lead, t.hands[lead][0]);
  const n = (lead + 1) % 4;
  const led = suitOf(t.trick[0].card);
  const off = t.hands[n].find(c => suitOf(c) !== led);
  if (off !== undefined && t.hands[n].some(c => suitOf(c) === led)) {
    assert.strictEqual(t.play(n, off).k, 'err.followSuit');
  }
  t.closeAll();
});

function setup(hakem, tricks) {
  const t = fresh({ timeScale: 1 });
  t.addHuman('Ali', 'u1');
  t.hakem = hakem;
  t.tricks = tricks.slice();
  t.phase = 'play';
  t.hands = [[], [], [], []];
  return t;
}

test('Punkte: normal 1, Kot 2, Hakem-Kot 3', () => {
  let t = setup(0, [7, 3]); t._endHand(0, 0); assert.deepStrictEqual(t.score, [1, 0]); t.closeAll();
  t = setup(0, [7, 0]); t._endHand(0, 0); assert.deepStrictEqual(t.score, [2, 0]); assert.strictEqual(t.result.kind, 'kot'); t.closeAll();
  t = setup(0, [0, 7]); t._endHand(1, 0); assert.deepStrictEqual(t.score, [0, 3]); assert.strictEqual(t.result.kind, 'hakemKot'); t.closeAll();
  t = setup(0, [2, 7]); t._endHand(1, 0); assert.deepStrictEqual(t.score, [0, 1]); t.closeAll();
  // Gegner wirft Kot, wenn sie selbst nicht Hakem sind: 2 Punkte für das Hakem-Team
  t = setup(1, [0, 7]); t._endHand(1, 1); assert.deepStrictEqual(t.score, [0, 2]); t.closeAll();
});

test('Hakem wechselt nur, wenn sein Team verliert; Spiel endet bei 7 Punkten', async () => {
  const t = fresh({ timeScale: 0.001 });
  t.addHuman('Ali', 'u1');
  t.begin();
  t.hakem = 2;
  t.phase = 'play'; t.tricks = [2, 7];
  t._endHand(1, 0); // Team 1 gewinnt, Hakem (Team 0) verliert
  assert.strictEqual(t.phase, 'handEnd');
  await wait(60);
  assert.strictEqual(t.hakem, 3);
  t.closeAll();

  const u = fresh({ timeScale: 1 });
  u.addHuman('Ali', 'u1');
  u.begin();
  u.score = [6, 0]; u.tricks = [7, 2]; u.hakem = 0;
  u._endHand(0, 0);
  assert.strictEqual(u.phase, 'matchEnd');
  assert.strictEqual(u.matchWinner, 0);
  u.closeAll();
});

test('Simulation: vier Bots spielen ein ganzes Spiel regelkonform bis 7 Punkte', async () => {
  const t = fresh({ timeScale: 0.0005 });
  // Mensch, der abwesend ist, damit Autopilot spielt
  t.addHuman('Ali', 'u1');
  t.seats[0].connected = false;
  let tricks = 0, bad = 0, seen = 0, final = [0, 0];
  const orig = t.play.bind(t);
  t.play = (s, c, a) => { const r = orig(s, c, a); if (r) bad++; else tricks++; return r; };
  let done = false;
  t.onChange = tt => { if (tt.phase === 'matchEnd') { done = true; seen = tt.matchWinner; final = tt.score.slice(); } };
  t.begin();
  for (let i = 0; i < 400 && !done; i++) await wait(10);
  assert.ok(done, 'Spiel kam zum Ende');
  assert.strictEqual(bad, 0);
  assert.ok(Math.max(...final) >= 7);
  assert.ok(seen === 0 || seen === 1);
  assert.ok(tricks >= 7 * 52 / 52);
  t.closeAll();
});

test('Mit/ohne Bots: nur wenn kein anderer Mensch am Tisch sitzt', () => {
  const t = fresh({ timeScale: 1 });
  t.addHuman('Ali', 'u1');
  assert.strictEqual(t.setBotsOn(false, 'u1'), null);
  assert.strictEqual(t.seats.filter(s => s && s.bot).length, 0);
  assert.strictEqual(t.botsOn, false);
  t.addHuman('Bea', 'u2');
  assert.strictEqual(t.setBotsOn(true, 'u1').k, 'err.botsOthers');
  t.leave(1);
  assert.strictEqual(t.setBotsOn(true, 'u1'), null);
  assert.strictEqual(t.seats.filter(s => s && s.bot).length, 3);
  t.leave(0);
  assert.strictEqual(t.botsOn, true);
  assert.ok(t.seats.every(s => !s));
  t.closeAll();
});

test('Ohne Bots beginnt nichts vor dem vierten Menschen', async () => {
  const t = fresh({ timeScale: 0.001, turnMs: 60000000 });
  t.addHuman('A', 'a'); t.setBotsOn(false, 'a');
  t.addHuman('B', 'b'); t.addHuman('C', 'c');
  await wait(30);
  assert.strictEqual(t.phase, 'idle');
  t.addHuman('D', 'd');
  await wait(50);
  assert.strictEqual(t.phase, 'chooseTrump');
  t.closeAll();
});

test('Mensch übernimmt einen Bot-Platz mit dessen Karten; Verlassen mitten in der Hand', () => {
  const t = fresh({ timeScale: 1 });
  t.addHuman('A', 'a');
  t.begin();
  const cards = t.hands[1].slice();
  const r = t.addHuman('B', 'b');
  assert.strictEqual(r.seat, 1);
  assert.deepStrictEqual(t.view(1).hand, cards);
  t.leave(1);
  assert.strictEqual(t.seats[1].leaving, true);
  t.leave(0);
  assert.ok(t.seats.every(s => !s));
  t.closeAll();
});

test('Duell: zwei Plätze, 13 Karten, jeder sein eigenes Team, Bots spielen zu Ende', async () => {
  const t = fresh({ timeScale: 0.0005, players: 2 });
  t.addHuman('Ali', 'u1');
  assert.strictEqual(t.seats.length, 2);
  assert.strictEqual(t.seats.filter(s => s && s.bot).length, 1);
  t.seats[0].connected = false;
  let bad = 0, done = false, final = [0, 0], hands13 = false;
  const orig = t.play.bind(t);
  t.play = (s, c, a) => { const r = orig(s, c, a); if (r) bad++; return r; };
  t.onChange = tt => {
    if (tt.phase === 'play' && tt.hands[0].length === 13 && tt.hands[1].length === 13) hands13 = true;
    if (tt.phase === 'matchEnd') { done = true; final = tt.score.slice(); }
  };
  t.begin();
  for (let i = 0; i < 400 && !done; i++) await wait(10);
  assert.ok(done);
  assert.strictEqual(bad, 0);
  assert.ok(hands13);
  assert.ok(Math.max(...final) >= 7);
  assert.strictEqual(t.view(0).players, 2);
  t.closeAll();
});

test('Zurückkehren nach Verlassen mitten in der Hand: derselbe Platz, nie doppelt', () => {
  const t = fresh({ timeScale: 1 });
  t.addHuman('A', 'a'); t.addHuman('B', 'b');
  t.begin();
  const seatA = t.seatByUid('a');
  t.leave(seatA);
  assert.strictEqual(t.seats[seatA].leaving, true);
  const r = t.addHuman('A', 'a');
  assert.strictEqual(r.seat, seatA);
  assert.strictEqual(t.seats.filter(s => s && s.uid === 'a').length, 1);
  assert.strictEqual(t.seats[seatA].leaving, false);
  t.closeAll();
});

test('Zweimal keine Aktion: Spieler wird vom Tisch genommen (onKick)', async () => {
  const kicked = [];
  const t = fresh({ timeScale: 0.002, turnMs: 20000, onKick: (s, u) => kicked.push(u) });
  t.addHuman('A', 'a'); t.addHuman('B', 'b');
  t.begin();
  for (let i = 0; i < 300 && !kicked.length; i++) await wait(10);
  assert.ok(kicked.length >= 1, 'jemand wurde gekickt');
  t.closeAll();
});

test('Getrennter Spieler wird nach der Wartezeit entfernt', async () => {
  const t = fresh({ timeScale: 0.0005 });
  t.addHuman('A', 'a'); t.addHuman('B', 'b');
  t.setConnected(0, false);
  await wait(80);
  assert.strictEqual(t.seats[0] && t.seats[0].uid === 'a' && !t.seats[0].leaving ? 1 : 0, 0);
  t.closeAll();
});
