'use strict';
// Hokm: Spielregeln als Zustandsautomat ohne Netzwerkcode.
// 4 Plätze, Teams: Plätze 0+2 gegen 1+3 (Team = Platz % 2); als Duell 2 Plätze (0 gegen 1, jeder ein Team). Karten 0..51:
// Farbe = floor(c/13) (0 Kreuz, 1 Karo, 2 Herz, 3 Pik), Rang = c%13+2 (Ass = 14).
const SEATS = 4;
const WIN_TRICKS = 7;
const WIN_POINTS = 7;
const BOT_NAMES = ['Arash', 'Bahar', 'Dariush', 'Laleh', 'Kaveh', 'Roxana', 'Shapur', 'Mina'];

const CFG = {
  startDelay: 1500,  // bis die erste Hand beginnt
  trickPause: 1800,  // fertiger Stich bleibt sichtbar
  handPause: 7000,   // nach einer Hand
  matchPause: 14000, // nach dem Spielende
  dropMs: 60000,     // so lange hält ein getrennter Spieler seinen Platz (Autopilot), dann wird er entfernt
  thinkMin: 700, thinkMax: 1700, // Bots denken
};

const E = (k, p) => ({ k, p });
const suitOf = c => Math.floor(c / 13);
const rankOf = c => (c % 13) + 2;

function shuffle(a, rnd) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const sortHand = h => h.sort((a, b) => suitOf(a) - suitOf(b) || rankOf(a) - rankOf(b));

// Stärke einer Karte in einem Stich: Trumpf schlägt Angespieltes, Rest zählt nichts.
function power(c, led, trump) {
  const s = suitOf(c);
  if (s === trump) return 100 + rankOf(c);
  if (s === led) return rankOf(c);
  return 0;
}
// Platz, der den (vollständigen oder angefangenen) Stich gerade gewinnt.
function trickWinner(trick, trump) {
  const led = suitOf(trick[0].card);
  let best = trick[0];
  for (const t of trick) if (power(t.card, led, trump) > power(best.card, led, trump)) best = t;
  return best.seat;
}
// Erlaubte Karten: Farbe bedienen, wenn möglich.
function legalCards(hand, trick) {
  if (!trick.length) return hand.slice();
  const led = suitOf(trick[0].card);
  const same = hand.filter(c => suitOf(c) === led);
  return same.length ? same : hand.slice();
}

// ---------- Bot-Logik (reine Funktionen) ----------
function botTrump(hand) {
  const n = [0, 0, 0, 0], sum = [0, 0, 0, 0];
  for (const c of hand) { n[suitOf(c)]++; sum[suitOf(c)] += rankOf(c); }
  let best = 0;
  for (let s = 1; s < 4; s++) if (n[s] > n[best] || (n[s] === n[best] && sum[s] > sum[best])) best = s;
  return best;
}
const lowest = (cs, trump) => cs.slice().sort((a, b) =>
  (suitOf(a) === trump) - (suitOf(b) === trump) || rankOf(a) - rankOf(b))[0];

function botCard(seat, hand, trick, trump, n = 4) {
  const legal = legalCards(hand, trick);
  if (legal.length === 1) return legal[0];
  const nonTrump = legal.filter(c => suitOf(c) !== trump);
  if (!trick.length) {
    // Anspiel: möglichst ein Ass, sonst die höchste Nicht-Trumpf-Karte, sonst kleinster Trumpf.
    const ace = nonTrump.find(c => rankOf(c) === 14);
    if (ace !== undefined) return ace;
    if (nonTrump.length) return nonTrump.sort((a, b) => rankOf(b) - rankOf(a))[0];
    return lowest(legal, trump);
  }
  const led = suitOf(trick[0].card);
  const win = trickWinner(trick, trump);
  const best = trick.find(t => t.seat === win).card;
  const partnerWins = n === 4 && win === (seat + 2) % 4;
  const beaters = legal.filter(c => power(c, led, trump) > power(best, led, trump));
  const cheapest = cs => cs.slice().sort((a, b) => power(a, led, trump) - power(b, led, trump))[0];
  if (partnerWins && trick.length === n - 1) return lowest(legal, trump);
  if (partnerWins) {
    // Partner liegt vorn: nur überbieten, wenn der Gegner danach noch gefährlich werden kann – hier einfach klein bleiben.
    return lowest(legal, trump);
  }
  if (beaters.length) return cheapest(beaters);
  return lowest(legal, trump);
}

class Table {
  constructor(opts = {}) {
    this.id = opts.id || 't';
    this.name = opts.name || this.id;
    this.kind = opts.kind || 'normal';
    this.n = opts.players === 2 ? 2 : SEATS; // Plätze am Tisch: 4 (2 gegen 2) oder 2 (Duell)
    this.turnMs = opts.turnMs || 30000;
    this.scale = opts.timeScale ?? (Number(process.env.TIME_SCALE) || 1);
    this.rnd = opts.rnd || Math.random;
    this.onChange = opts.onChange || (() => {});
    this.onKick = opts.onKick || (() => {}); // (seat, uid): Spieler wegen Untätigkeit vom Tisch genommen
    this.botsOn = true;
    this.timer = null;
    this._reset();
  }

  // ---------- Hilfen ----------
  _reset() {
    this._clear();
    this.seats = Array(this.n).fill(null);
    this._resetMatch();
  }
  _resetMatch() {
    this.phase = 'idle';
    this.handNo = 0;
    this.score = [0, 0];
    this.hakem = -1;
    this.trump = -1;
    this.hands = Array.from({ length: this.n }, () => []);
    this.rest = Array.from({ length: this.n }, () => []);
    this.trick = [];
    this.lastTrick = null;
    this.tricks = [0, 0];
    this.toAct = -1;
    this.deadline = 0;
    this.result = null;
    this.log = [];
    this.matchWinner = -1;
  }
  _clear() { if (this.timer) { clearTimeout(this.timer); this.timer = null; } }
  _after(ms, fn) {
    this._clear();
    this.timer = setTimeout(() => { this.timer = null; fn(); }, Math.max(0, ms * this.scale));
    if (this.timer.unref) this.timer.unref();
  }
  _log(k, p) { this.log.push({ k, p: p || {} }); if (this.log.length > 40) this.log.shift(); }
  _changed() { try { this.onChange(this); } catch (e) { /* Netzwerkfehler dürfen das Spiel nicht stören */ } }
  _humans() { return this.seats.filter(s => s && !s.bot && !s.leaving).length; }
  _full() { return this.seats.every(Boolean); }
  _auto(i) { const s = this.seats[i]; return !s || s.bot || s.away || s.leaving || !s.connected; }
  _botName() {
    const used = new Set(this.seats.filter(Boolean).map(s => s.name));
    return BOT_NAMES.find(n => !used.has(n)) || 'Bot' + Math.floor(this.rnd() * 99);
  }
  _fillBots() {
    if (!this.botsOn || !this._humans()) return;
    for (let i = 0; i < this.n; i++) {
      if (!this.seats[i]) this.seats[i] = { name: this._botName(), bot: true, connected: true };
    }
  }
  _inHand() { return this.phase === 'chooseTrump' || this.phase === 'play'; }

  // ---------- Plätze ----------
  seatByUid(uid) { return this.seats.findIndex(s => s && !s.bot && !s.leaving && s.uid === uid); }

  addHuman(name, uid) {
    const old = this.seatByUid(uid);
    if (old >= 0) { this.setConnected(old, true); return { seat: old }; }
    // Wer mitten in der Hand gegangen ist und zurückkommt, bekommt seinen alten Platz (nie zwei Plätze pro Spieler)
    const back = this.seats.findIndex(s => s && !s.bot && s.leaving && s.uid === uid);
    if (back >= 0) {
      const s = this.seats[back];
      s.leaving = false; s.away = false; s.misses = 0; s.connected = true; s.name = name;
      clearTimeout(s.drop);
      this._arm();
      this._changed();
      return { seat: back };
    }
    let i = this.seats.findIndex(s => !s);
    if (i < 0) i = this.seats.findIndex(s => s && s.bot); // Mensch ersetzt einen Bot (übernimmt dessen Karten)
    if (i < 0) return E('err.full');
    this.seats[i] = { name, uid, bot: false, connected: true, away: false, misses: 0 };
    this._fillBots();
    this._log('log.join', { name });
    this._arm();
    this._maybeStart();
    this._changed();
    return { seat: i };
  }

  setConnected(i, on) {
    const s = this.seats[i];
    if (!s || s.bot) return;
    s.connected = !!on;
    clearTimeout(s.drop);
    if (on) { s.away = false; s.misses = 0; } else {
      // Wer die Verbindung verliert und nicht zurückkommt, geht nach einer Weile (sonst spielt der Autopilot ewig)
      s.drop = setTimeout(() => { if (this.seats[i] === s && !s.connected) this.leave(i); }, CFG.dropMs * this.scale);
      if (s.drop.unref) s.drop.unref();
    }
    this._arm();
    this._changed();
  }

  leave(i) {
    const s = this.seats[i];
    if (!s || s.bot) return;
    clearTimeout(s.drop);
    if (this._inHand()) s.leaving = true; else this.seats[i] = null;
    if (!this._humans()) { this._shutdown(); } else {
      this._arm(); this._maybeStart();
    }
    this._changed();
  }

  _shutdown() {
    this._reset();
    this.botsOn = true;
  }

  closeAll() { this._shutdown(); }

  // Taste „mit/ohne Bots“. Nur wenn kein anderer Mensch am Tisch sitzt.
  setBotsOn(on, uid) {
    const others = this.seats.filter(s => s && !s.bot && !s.leaving && s.uid !== uid).length;
    if (others) return E('err.botsOthers');
    on = !!on;
    if (on === this.botsOn) return null;
    this.botsOn = on;
    if (on) {
      this._fillBots();
      this._maybeStart();
    } else {
      // Hand abbrechen, Bots gehen, der Mensch bleibt sitzen.
      this._clear();
      this.seats = this.seats.map(s => (s && !s.bot ? s : null));
      this._resetMatch();
    }
    this._changed();
    return null;
  }

  // ---------- Ablauf ----------
  _maybeStart() {
    if (this.phase !== 'idle') return;
    this._fillBots();
    if (!this._full() || !this._humans()) return;
    if (this.timer) return;
    this._after(CFG.startDelay, () => this.begin());
  }

  begin() {
    // wer gegangen ist, räumt jetzt den Platz
    this.seats = this.seats.map(s => (s && s.leaving ? null : s));
    if (!this._humans()) { this._shutdown(); this._changed(); return; }
    this._fillBots();
    if (!this._full()) { this._resetMatch(); this._changed(); return; }
    if (this.handNo === 0) {
      // Spielbeginn: wer das erste Ass bekommt, ist Hakem
      const deck = shuffle([...Array(52).keys()], this.rnd);
      const idx = deck.findIndex(c => rankOf(c) === 14);
      this.hakem = idx % this.n;
      this.score = [0, 0];
      this.matchWinner = -1;
      this._log('log.firstAce', { name: this.seats[this.hakem].name });
    }
    const deck = shuffle([...Array(52).keys()], this.rnd);
    for (let i = 0; i < this.n; i++) {
      this.hands[i] = sortHand(deck.slice(i * 5, i * 5 + 5));
      this.rest[i] = deck.slice(5 * this.n + i * 8, 5 * this.n + i * 8 + 8);
    }
    this.handNo++;
    this.trump = -1;
    this.trick = [];
    this.lastTrick = null;
    this.tricks = [0, 0];
    this.result = null;
    this.phase = 'chooseTrump';
    this.toAct = this.hakem;
    this._log('log.hakem', { name: this.seats[this.hakem].name });
    this._arm();
    this._changed();
  }

  // Zeitgeber für den Spieler am Zug: Bot/Autopilot denkt kurz, Mensch hat Bedenkzeit.
  _arm() {
    if (!this._inHand()) return;
    if (this.phase === 'play' && this.toAct < 0) return; // Stichpause läuft
    const seat = this.phase === 'chooseTrump' ? this.hakem : this.toAct;
    if (seat < 0) return;
    if (this._auto(seat)) {
      this.deadline = 0;
      const ms = CFG.thinkMin + this.rnd() * (CFG.thinkMax - CFG.thinkMin);
      this._after(ms, () => this._doBot(seat));
    } else {
      this.deadline = Date.now() + this.turnMs * this.scale;
      this._after(this.turnMs, () => {
        const s = this.seats[seat];
        let kick = false;
        if (s) { s.misses = (s.misses || 0) + 1; if (s.misses >= 2) { s.away = true; kick = true; } }
        this._doBot(seat);
        // zweimal nicht gespielt: vom Tisch nehmen (nicht nur Autopilot)
        if (kick && this.seats[seat] === s && !s.leaving) { this.onKick(seat, s.uid); this.leave(seat); }
      });
    }
  }

  _doBot(seat) {
    if (this.phase === 'chooseTrump' && seat === this.hakem) {
      this.chooseTrump(seat, botTrump(this.hands[seat]), true);
    } else if (this.phase === 'play' && seat === this.toAct) {
      this.play(seat, botCard(seat, this.hands[seat], this.trick, this.trump, this.n), true);
    }
  }

  _human(seat, auto) {
    const s = this.seats[seat];
    if (s && !s.bot && !auto) { s.misses = 0; s.away = false; }
  }

  chooseTrump(seat, suit, auto) {
    if (this.phase !== 'chooseTrump') return E('err.notNow');
    if (seat !== this.hakem) return E('err.notHakem');
    if (!Number.isInteger(suit) || suit < 0 || suit > 3) return E('err.badSuit');
    this._human(seat, auto);
    this.trump = suit;
    for (let i = 0; i < this.n; i++) this.hands[i] = sortHand(this.hands[i].concat(this.rest[i]));
    this.rest = Array.from({ length: this.n }, () => []);
    this.phase = 'play';
    this.toAct = this.hakem;
    this._log('log.trump', { name: this.seats[seat].name, suit });
    this._arm();
    this._changed();
    return null;
  }

  play(seat, card, auto) {
    if (this.phase !== 'play' || this.toAct < 0) return E('err.notNow');
    if (seat !== this.toAct) return E('err.notYourTurn');
    const hand = this.hands[seat];
    if (!hand.includes(card)) return E('err.noCard');
    if (!legalCards(hand, this.trick).includes(card)) return E('err.followSuit');
    this._human(seat, auto);
    hand.splice(hand.indexOf(card), 1);
    this.trick.push({ seat, card });
    if (this.trick.length < this.n) {
      this.toAct = (seat + 1) % this.n;
      this._arm();
    } else {
      const w = trickWinner(this.trick, this.trump);
      this.tricks[w % 2]++;
      this.lastTrick = { cards: this.trick.slice(), winner: w };
      this.toAct = -1;
      this.deadline = 0;
      this._log('log.trick', { name: this.seats[w].name });
      this._after(CFG.trickPause, () => this._afterTrick(w));
    }
    this._changed();
    return null;
  }

  _afterTrick(w) {
    this.trick = [];
    const hk = this.hakem % 2;
    const a = this.tricks[0], b = this.tricks[1];
    if (a >= WIN_TRICKS || b >= WIN_TRICKS) return this._endHand(a >= WIN_TRICKS ? 0 : 1, hk);
    this.toAct = w;
    this._arm();
    this._changed();
  }

  _endHand(team, hk) {
    const loser = this.tricks[1 - team];
    let points = 1, kind = 'normal';
    if (loser === 0) {
      if (team === hk) { points = 2; kind = 'kot'; } else { points = 3; kind = 'hakemKot'; }
    }
    this.score[team] += points;
    this.result = { team, points, kind, tricks: this.tricks.slice(), score: this.score.slice() };
    this._log('log.hand', { t: team, points, kind });
    this.toAct = -1;
    if (this.score[team] >= WIN_POINTS) {
      this.phase = 'matchEnd';
      this.matchWinner = team;
      this._log('log.match', { t: team });
      this._after(CFG.matchPause, () => { this._resetMatch(); this._maybeStartAfterMatch(); });
    } else {
      this.phase = 'handEnd';
      // Hakem bleibt, wenn sein Team gewonnen hat, sonst kommt der nächste Platz dran
      this._after(CFG.handPause, () => {
        if (team !== hk) this.hakem = (this.hakem + 1) % this.n;
        this.begin();
      });
    }
    this._changed();
  }
  _maybeStartAfterMatch() {
    this.seats = this.seats.map(s => (s && s.leaving ? null : s));
    if (!this._humans()) { this._shutdown(); this._changed(); return; }
    this._maybeStart();
    this._changed();
  }

  // ---------- Sicht eines Platzes ----------
  view(seat) {
    const me = this.seats[seat];
    const myTurn = this.phase === 'play' && this.toAct === seat;
    return {
      id: this.id, name: this.name, kind: this.kind,
      phase: this.phase, me: seat, team: seat % 2, players: this.n,
      handNo: this.handNo, score: this.score.slice(), tricks: this.tricks.slice(),
      hakem: this.hakem, trump: this.trump, toAct: this.phase === 'chooseTrump' ? this.hakem : this.toAct,
      seats: this.seats.map((s, i) => s ? {
        name: s.name, bot: !!s.bot, connected: !!s.connected, away: !!s.away,
        count: this.hands[i].length + this.rest[i].length,
      } : null),
      hand: me ? this.hands[seat].slice() : [],
      first5: this.phase === 'chooseTrump',
      legal: myTurn ? legalCards(this.hands[seat], this.trick) : [],
      trick: this.trick.slice(), lastTrick: this.lastTrick,
      result: this.result, matchWinner: this.matchWinner,
      turnLeft: this.deadline ? Math.max(0, this.deadline - Date.now()) : 0,
      turnMs: this.turnMs * this.scale,
      botsOn: this.botsOn, humans: this._humans(),
      log: this.log.slice(-12),
    };
  }

  lobbyInfo() {
    return {
      id: this.id, name: this.name, kind: this.kind,
      humans: this._humans(), bots: this.seats.filter(s => s && s.bot).length,
      botsOn: this.botsOn, seats: this.n, turnSec: Math.round(this.turnMs / 1000),
      score: this.score.slice(), phase: this.phase,
    };
  }
}

module.exports = { Table, CFG, SEATS, suitOf, rankOf, power, trickWinner, legalCards, botCard, botTrump, shuffle };
