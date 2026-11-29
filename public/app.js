'use strict';
(() => {
  const root = document.getElementById('app');
  const netEl = document.getElementById('net');
  const toastEl = document.getElementById('toast');
  // Läuft das Spiel unter einem Pfad (z. B. https://domain/hokm/), gelten alle Adressen relativ dazu
  const BASE = location.pathname.replace(/[^/]*$/, '');
  const url = (p) => BASE + String(p).replace(/^\//, '');
  const SUIT = ['♣', '♦', '♥', '♠'];
  const RANK = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
  const suitOf = (c) => Math.floor(c / 13);
  const rankOf = (c) => (c % 13) + 2;

  let ws = null;
  let state = null; // letzter Tischzustand
  let stateAt = 0;
  let lobby = [];
  let user = null; // { username } – nur ein Name, keine Konten
  let booted = false;
  let authMsg = '';
  let replaced = false;
  // Spieler-ID: einmal zufällig erzeugt und im Browser gemerkt, damit man nach einem Abbruch an den Platz zurückkommt
  const NAME_RE = /^[\p{L}\p{N} _.-]{2,16}$/u;
  const cleanName = (v) => String(v || '').normalize('NFC').trim().replace(/\s+/g, ' ');
  let pid = '';
  try { pid = localStorage.getItem('hokm_pid') || ''; } catch { /* egal */ }
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(pid)) {
    const b = new Uint8Array(18);
    crypto.getRandomValues(b);
    pid = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    try { localStorage.setItem('hokm_pid', pid); } catch { /* egal */ }
  }
  let reconnectTimer = null;

  // Sprache: gemerkt im Browser, sonst nach der Browser-Sprache (de, fa, sonst en)
  const browserLang = () => {
    const b = String(navigator.language || '').toLowerCase();
    return b.startsWith('de') ? 'de' : b.startsWith('fa') ? 'fa' : 'en';
  };
  let lang = 'en';
  try {
    const v = localStorage.getItem('hokm_lang');
    lang = I18N.langs.includes(v) ? v : browserLang();
  } catch { lang = browserLang(); }
  // Persisch läuft von rechts nach links; der Spieltisch selbst bleibt gespiegelt-frei (CSS)
  const applyLang = () => {
    document.documentElement.lang = lang;
    document.documentElement.dir = I18N.rtl.includes(lang) ? 'rtl' : 'ltr';
  };
  applyLang();
  const T = (k, p) => I18N.t(lang, k, p);
  const srv = (m, fallback) => (m && m.k ? T(m.k, m.p) : (m && (m.msg || m.error)) || fallback);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const suitHTML = (s) => `<span class="${s === 1 || s === 2 ? 'red' : ''}">${SUIT[s]}</span>`;
  const teamName = (t) => (state && state.players === 2 ? T(t === state.team ? 'ui.you' : 'ui.opponent') : T(state && t === state.team ? 'ui.we' : 'ui.they'));

  function logLine(l) {
    const p = { ...(l.p || {}) };
    if (p.suit != null) p.s = SUIT[p.suit] + ' ' + T('ui.suit' + p.suit);
    if (p.t != null) p.team = teamName(p.t);
    if (p.points != null) p.pt = T('ui.pt');
    if (l.k === 'log.hand') p.kind = p.kind === 'kot' ? ' – ' + T('log.kot') : p.kind === 'hakemKot' ? ' – ' + T('log.hakemKot') : '';
    return T(l.k, p);
  }

  function setLang(l) {
    lang = l;
    try { localStorage.setItem('hokm_lang', l); } catch { /* egal */ }
    applyLang();
    netEl.textContent = T('ui.netLost');
    root.innerHTML = '';
    render();
  }
  const langHTML = () => `<span class="langsw" role="group" aria-label="Language"><button type="button" data-lang="de" class="${lang === 'de' ? 'on' : ''}">DE</button><button type="button" data-lang="en" class="${lang === 'en' ? 'on' : ''}">EN</button><button type="button" data-lang="fa" lang="fa" class="${lang === 'fa' ? 'on' : ''}">فا</button></span>`;
  function tableName(t) {
    const m = /^tisch-(\d+)$/.exec(t.id || '');
    if (m) return T('ui.table', { n: m[1] });
    const d = /^duell-(\d+)$/.exec(t.id || '');
    if (d) return T('ui.duel', { n: d[1] });
    if (t.id === 'anfaenger') return T('ui.beginnerTable');
    return t.name;
  }
  function bindLang() {
    root.querySelectorAll('[data-lang]').forEach((b) => { b.onclick = () => setLang(b.dataset.lang); });
  }

  // --------------------------------------------------------------- Netzwerk

  function connect() {
    clearTimeout(reconnectTimer);
    if (!user || replaced) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const q = `?pid=${encodeURIComponent(pid)}&name=${encodeURIComponent(user.username)}`;
    const sock = new WebSocket(`${proto}://${location.host}${url('ws')}${q}`);
    ws = sock;
    let opened = false;
    sock.onopen = () => { opened = true; netEl.hidden = true; render(); };
    sock.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      onMessage(m);
    };
    sock.onclose = (ev) => {
      if (ws !== sock) return;
      if (replaced || ev.code === 4001) return;
      state = null;
      netEl.textContent = T('ui.netLost');
      netEl.hidden = false;
      reconnectTimer = setTimeout(connect, 1500);
    };
  }

  function boot() {
    let name = '';
    try { name = localStorage.getItem('hokm_name') || ''; } catch { /* egal */ }
    if (NAME_RE.test(cleanName(name))) user = { username: cleanName(name) };
    booted = true;
    if (user) connect();
    render();
  }

  function submitName(form) {
    const name = cleanName(form.username.value);
    if (!NAME_RE.test(name)) { authMsg = T('err.name'); return render(form.username.value); }
    try { localStorage.setItem('hokm_name', name); } catch { /* egal */ }
    user = { username: name };
    replaced = false;
    authMsg = '';
    connect();
    render();
  }

  /** Zurück zur Namenseingabe (nur aus der Lobby, nicht am Tisch) */
  function changeName() {
    user = null; state = null; authMsg = '';
    const old = ws;
    ws = null;
    if (old) old.close();
    clearTimeout(reconnectTimer);
    netEl.hidden = true;
    render();
  }

  function send(m) {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
    else toast(T('err.reconnecting'));
  }

  function onMessage(m) {
    switch (m.t) {
      case 'lobby': lobby = m.tables; if (!state) render(); break;
      case 'state': state = m.s; stateAt = Date.now(); render(); break;
      case 'left':
        state = null;
        render();
        if (m.reason === 'idle') toast(T('ui.idleKick'));
        break;
      case 'error':
        if (m.code === 'replaced') { replaced = true; state = null; render(); break; }
        toast(srv(m, 'Error'));
        break;
      default:
    }
  }

  // --------------------------------------------------------------- Feedback
  // Der Dialog liegt außerhalb von #app, weil der Tisch bei jedem Zug neu gezeichnet wird.
  let fbBusy = false;
  function openFeedback() {
    let el = document.getElementById('fb');
    if (!el) {
      el = document.createElement('div');
      el.id = 'fb';
      el.className = 'modal';
      document.body.appendChild(el);
    }
    el.innerHTML = `<form class="card-panel stack" id="fbform" role="dialog" aria-modal="true" aria-labelledby="fbtitle" novalidate>
        <h2 id="fbtitle">${T('ui.feedbackTitle')}</h2>
        <p class="hint">${T('ui.feedbackHint')}</p>
        <textarea id="fbtext" name="text" rows="6" maxlength="2000" required></textarea>
        <div><label class="hint" for="fbcontact">${T('ui.feedbackContact')}</label>
          <input id="fbcontact" name="contact" type="text" maxlength="120" autocomplete="email"></div>
        <p class="formerr" role="alert" hidden></p>
        <div class="row"><button class="btn" type="submit">${T('ui.feedbackSend')}</button>
          <button class="btn ghost" type="button" id="fbcancel">${T('ui.cancel')}</button></div>
      </form>`;
    el.hidden = false;
    const form = el.querySelector('form');
    const close = () => { el.hidden = true; el.innerHTML = ''; };
    el.querySelector('#fbcancel').onclick = close;
    el.onclick = (e) => { if (e.target === el) close(); };
    el.onkeydown = (e) => { if (e.key === 'Escape') close(); };
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (fbBusy) return;
      const errEl = form.querySelector('.formerr');
      const text = form.text.value.trim();
      if (text.length < 3) { errEl.textContent = T('err.feedbackEmpty'); errEl.hidden = false; return; }
      fbBusy = true;
      try {
        const r = await fetch(url('api/feedback'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, contact: form.contact.value.trim(), name: user ? user.username : '', lang }),
        });
        let data = null;
        try { data = await r.json(); } catch { /* leer */ }
        if (r.ok) { close(); toast(T('ui.feedbackThanks')); }
        else { errEl.textContent = srv(data, T('err.generic')); errEl.hidden = false; }
      } catch { errEl.textContent = T('err.reconnecting'); errEl.hidden = false; }
      fbBusy = false;
    };
    form.text.focus();
  }
  const fbButton = () => `<button type="button" class="btn ghost small" data-fb>${T('ui.feedback')}</button>`;
  function bindFeedback() {
    root.querySelectorAll('[data-fb]').forEach((b) => { b.onclick = (e) => { e.preventDefault(); openFeedback(); }; });
  }

  let toastTimer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toastEl.hidden = true), 3600);
  }

  // ----------------------------------------------------------------- Render

  function render(keepName) {
    if (!booted) return;
    if (!user) renderAuth(keepName);
    else if (replaced) renderReplaced();
    else if (!state) renderLobby();
    else renderTable();
  }

  function renderAuth(keepName) {
    let saved = '';
    try { saved = localStorage.getItem('hokm_name') || ''; } catch { /* egal */ }
    const name = keepName ?? saved;
    root.innerHTML = `
      <section class="start card-panel">
        <h1 class="logo">Hokm</h1>
        <p class="sub">${T('ui.sub')}</p>
        <div class="authtop">${langHTML()}</div>
        <form id="authform" class="stack" autocomplete="on" novalidate>
          <div>
            <label class="hint" for="username">${T('ui.yourName')}</label>
            <input id="username" name="username" type="text" maxlength="16" value="${esc(name)}" autocomplete="nickname" spellcheck="false" required>
            <small class="fine">${T('ui.nameHelp')}</small>
          </div>
          <p class="formerr" role="alert" ${authMsg ? '' : 'hidden'}>${esc(authMsg)}</p>
          <button class="btn big" type="submit">${T('ui.play')}</button>
        </form>
        ${rulesHTML()}
        <p class="legal">${T('ui.legal')} · <a href="datenschutz.html">${T('ui.privacy')}</a> · <a href="#" data-fb>${T('ui.feedback')}</a></p>
      </section>`;
    bindLang();
    bindFeedback();
    document.getElementById('authform').onsubmit = (e) => { e.preventDefault(); submitName(e.target); };
    const first = document.getElementById('username');
    if (first) first.focus();
  }

  function renderReplaced() {
    root.innerHTML = `<section class="start card-panel"><h1 class="logo">Hokm</h1><p class="sub">${T('ui.replaced')}</p><button class="btn big" id="takeover">${T('ui.takeover')}</button></section>`;
    document.getElementById('takeover').onclick = () => { replaced = false; connect(); render(); };
  }

  const rulesHTML = () => `<details class="rules"><summary>${T('ui.rules')}</summary><ul>${[1, 2, 3, 4, 5, 6, 7].map((n) => `<li>${T('ui.rule' + n)}</li>`).join('')}</ul></details>`;

  function renderLobby() {
    const cards = lobby.map((t) => {
      const pips = Array.from({ length: t.seats }, (_, i) => `<span class="pip ${i < t.humans ? 'h' : i < t.humans + t.bots ? 'b' : ''}"></span>`).join('');
      return `<div class="tcard">
        <h3>${esc(tableName(t))}</h3>
        <div class="pips" aria-hidden="true">${pips}</div>
        <div class="meta">${T('ui.humans', { n: t.humans })}${t.bots ? ' · ' + T('ui.botsN', { n: t.bots }) : ''}<br>${T('ui.turnSec', { n: t.turnSec })}${t.score && (t.score[0] || t.score[1]) ? `<br>${T('ui.score')}: ${t.score[0]} : ${t.score[1]}` : ''}</div>
        <div class="botsrow">${t.botsOn ? T('ui.botsWith') : T('ui.botsWithout')}</div>
        <div class="row">
          <button class="btn" data-join="${esc(t.id)}">${T('ui.join')}</button>
          <button class="btn ghost small" data-bots="${esc(t.id)}" data-on="${t.botsOn ? 0 : 1}">${t.botsOn ? T('ui.botsTurnOff') : T('ui.botsTurnOn')}</button>
        </div>
      </div>`;
    }).join('');
    root.innerHTML = `<section class="lobby">
      <div class="userbar"><span>${T('ui.playingAs')} <b>${esc(user.username)}</b></span>
        <span class="userright">${langHTML()}${fbButton()}<button class="btn ghost small" id="changename">${T('ui.changeName')}</button></span></div>
      <h2>${T('ui.tables')}</h2>
      <p class="hint">${T('ui.tablesHint')}</p>
      <div class="tables">${cards}</div>
      ${rulesHTML()}
      <p class="legal"><a href="datenschutz.html">${T('ui.privacy')}</a></p>
    </section>`;
    bindLang();
    document.getElementById('changename').onclick = changeName;
    bindFeedback();
    root.querySelectorAll('[data-join]').forEach((b) => { b.onclick = () => send({ t: 'join', table: b.dataset.join }); });
    root.querySelectorAll('[data-bots]').forEach((b) => { b.onclick = () => send({ t: 'bots', table: b.dataset.bots, on: b.dataset.on === '1' }); });
  }

  // ----------------------------------------------------------------- Tisch

  // 0 unten (ich), 1 rechts, 2 oben (Partner bzw. Gegner im Duell), 3 links
const pos = (i) => (state.players === 2 ? ((i - state.me + 2) % 2) * 2 : (i - state.me + 4) % 4);
  const cardHTML = (c, cls = '', attrs = '') => {
    const s = suitOf(c), r = rankOf(c);
    return `<button type="button" class="card ${s === 1 || s === 2 ? 'r' : ''} ${cls}" ${attrs} aria-label="${RANK[r] || r} ${SUIT[s]}"><span>${RANK[r] || r}</span><span class="sy">${SUIT[s]}</span></button>`;
  };

  // Trumpf direkt neben dem Hakem, z. B. „Hokm: Kreuz ♣“
  const hokmTag = () => (state.trump >= 0 ? ` <span class="hokmtag">${T('ui.hokm')}: ${T('ui.suit' + state.trump)} ${suitHTML(state.trump)}</span>` : '');

  function seatHTML(i) {
    const s = state.seats[i];
    const p = pos(i);
    if (!s) return `<div class="seat p${p} empty"><div class="nm">${T('ui.empty')}</div></div>`;
    const tags = [];
    if (i === state.hakem) tags.push(`<span class="hk" title="${T('ui.hakem')}">♛ ${T('ui.hakem')}</span>${hokmTag()}`);
    if (s.bot) tags.push(T('ui.tagBot'));
    if (s.away || !s.connected) tags.push(T('ui.tagAway'));
    if (p === 2 && state.players === 4) tags.push(T('ui.partner'));
    return `<div class="seat p${p} ${i === state.hakem ? 'hakem' : ''} ${i === state.toAct ? 'turn' : ''} ${i % 2 === state.team ? 'team-me' : ''}">
      <div class="nm">${esc(s.name)}</div>
      <div class="sub2">${tags.join(' · ')}</div>
      <div class="backs">${'<i></i>'.repeat(Math.min(s.count, 13))}</div>
    </div>`;
  }

  function centerHTML() {
    const st = state;
    const trick = st.trick.length ? st.trick : (st.phase === 'play' && st.toAct < 0 && st.lastTrick ? st.lastTrick.cards : []);
    const winner = st.phase === 'play' && st.toAct < 0 && st.lastTrick ? st.lastTrick.winner : -1;
    let msg = '';
    if (st.phase === 'idle') {
      msg = st.humans && st.seats.every(Boolean) ? T('ui.starting') : T('ui.waitPlayers', { n: st.humans, max: st.players });
    } else if (st.phase === 'chooseTrump' && st.toAct !== st.me) {
      msg = T('ui.waitTrump', { name: st.seats[st.hakem] ? st.seats[st.hakem].name : '' });
    } else if (st.phase === 'handEnd' || st.phase === 'matchEnd') {
      const r = st.result;
      const kind = r.kind === 'kot' ? `<div>${T('ui.kot')}</div>` : r.kind === 'hakemKot' ? `<div>${T('ui.hakemKot')}</div>` : '';
      const head = st.phase === 'matchEnd' ? `<b>${T('ui.matchWon', { team: teamName(st.matchWinner) })}</b>` : `<b>${T('ui.handWon', { team: teamName(r.team), n: r.points })}</b>`;
      msg = `${head}${kind}<div class="hint">${r.tricks[st.team]} : ${r.tricks[1 - st.team]} · ${st.phase === 'matchEnd' ? T('ui.newMatch') : T('ui.nextHand')}</div>`;
    }
    const slots = trick.map((t) => `<div class="tslot p${pos(t.seat)} ${t.seat === winner ? 'win' : ''}">${cardHTML(t.card, 'sm')}</div>`).join('');
    return `<div class="mid">${slots}${msg ? `<div class="msgbox"><div>${msg}</div></div>` : ''}</div>`;
  }

  function meHTML() {
    const st = state;
    const myTurn = st.phase === 'play' && st.toAct === st.me;
    const legal = new Set(st.legal);
    const hand = st.hand.map((c) => cardHTML(c, myTurn ? (legal.has(c) ? 'ok' : 'dim') : '', legal.has(c) && myTurn ? `data-c="${c}"` : 'disabled')).join('');
    let top = '';
    if (st.phase === 'chooseTrump' && st.toAct === st.me) {
      top = `<div class="turnbanner">${T('ui.pickTrump')}</div><div class="trumppick">${[0, 1, 2, 3].map((s) => `<button class="btn" data-suit="${s}" title="${T('ui.suit' + s)}">${suitHTML(s)}</button>`).join('')}</div>`;
    } else if (myTurn) {
      top = `<div class="turnbanner">${T('ui.yourTurn')} <span id="timer" class="hint"></span></div>`;
    } else if ((st.phase === 'play' || st.phase === 'chooseTrump') && st.toAct >= 0 && st.seats[st.toAct]) {
      top = `<div class="turnbanner">${T('ui.turnOf', { name: esc(st.seats[st.toAct].name) })} <span id="timer" class="hint"></span></div>`;
    } else top = '<div class="turnbanner">&nbsp;</div>';
    const tags = [];
    if (st.me === st.hakem) tags.push(`<span class="hk">♛ ${T('ui.hakem')}</span>${hokmTag()}`);
    return `<div class="me-wrap ${st.me === st.hakem ? 'hakem' : ''}">${top}<div class="hand">${hand}</div><div class="sub2 hint">${esc(user.username)} ${tags.join(' ')}</div></div>`;
  }

  function renderTable() {
    const st = state;
    const bots = st.humans === 1 ? `<button class="btn ghost small" id="botsbtn">${st.botsOn ? T('ui.botsTurnOff') : T('ui.botsTurnOn')}</button>` : '';
    const seats = (st.players === 2 ? [1] : [1, 2, 3]).map((d) => seatHTML((st.me + d) % st.players)).join('');
    root.innerHTML = `<section class="table">
      <div class="bar">
        <button class="btn ghost small" id="leave">${T('ui.leave')}</button>
        <span class="scoreboard">
          <span class="sc">${st.players === 2 ? T('ui.you') : T('ui.we')} <b>${st.score[st.team]}</b></span>
          <span class="sc">${st.players === 2 ? T('ui.opponent') : T('ui.they')} <b>${st.score[1 - st.team]}</b></span>
          <span class="sc">${T('ui.tricksLabel')} <b>${st.tricks[st.team]}</b> : <b>${st.tricks[1 - st.team]}</b></span>
        </span>
        <span class="userright">${bots}${langHTML()}${fbButton()}</span>
      </div>
      <div class="felt">${seats}${centerHTML()}${meHTML()}</div>
      <div class="log" id="log">${st.log.map((l) => `<div>${esc(logLine(l))}</div>`).join('')}</div>
      ${rulesHTML()}
    </section>`;
    bindLang();
    const log = document.getElementById('log');
    if (log) log.scrollTop = log.scrollHeight;
    document.getElementById('leave').onclick = () => send({ t: 'leave' });
    bindFeedback();
    const bb = document.getElementById('botsbtn');
    if (bb) bb.onclick = () => send({ t: 'bots', on: !st.botsOn });
    root.querySelectorAll('[data-suit]').forEach((b) => { b.onclick = () => send({ t: 'trump', suit: Number(b.dataset.suit) }); });
    root.querySelectorAll('.hand [data-c]').forEach((b) => { b.onclick = () => send({ t: 'play', card: Number(b.dataset.c) }); });
    tickTimer();
  }

  // Restzeit am Zug anzeigen
  function tickTimer() {
    const el = document.getElementById('timer');
    if (!el || !state || !state.turnLeft) { if (el) el.textContent = ''; return; }
    el.textContent = Math.max(0, Math.ceil((state.turnLeft - (Date.now() - stateAt)) / 1000)) + ' s';
  }
  setInterval(tickTimer, 500);

  boot();
})();
