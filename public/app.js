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
  let user = null;
  let booted = false;
  let authMode = 'login';
  let authMsg = '';
  let busy = false;
  let replaced = false;
  let reconnectTimer = null;

  // Sprache: gemerkt im Browser, sonst nach der Browser-Sprache
  let lang = 'en';
  try {
    const v = localStorage.getItem('hokm_lang');
    lang = v === 'de' || v === 'en' ? v : String(navigator.language || '').toLowerCase().startsWith('de') ? 'de' : 'en';
  } catch { lang = String(navigator.language || '').toLowerCase().startsWith('de') ? 'de' : 'en'; }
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
    if (l.k === 'log.hand') p.kind = p.kind === 'kot' ? ' – Kot' : p.kind === 'hakemKot' ? ' – Hakem-Kot' : '';
    return T(l.k, p);
  }

  function setLang(l) {
    lang = l;
    try { localStorage.setItem('hokm_lang', l); } catch { /* egal */ }
    document.documentElement.lang = l;
    netEl.textContent = T('ui.netLost');
    root.innerHTML = '';
    render();
  }
  /** Spielauswahl: Baccarat und Poker liegen auf der gleichen Domain. */
  const gamesHTML = () => `<nav class="games" aria-label="Game"><a href="../">Baccarat</a><a href="../poker/">Poker</a><a class="on" href="./" aria-current="page">Hokm</a></nav>`;
  const langHTML = () => `<span class="langsw" role="group" aria-label="Language"><button type="button" data-lang="de" class="${lang === 'de' ? 'on' : ''}">DE</button><button type="button" data-lang="en" class="${lang === 'en' ? 'on' : ''}">EN</button></span>`;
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
    const sock = new WebSocket(`${proto}://${location.host}${url('ws')}`);
    ws = sock;
    let opened = false;
    sock.onopen = () => { opened = true; netEl.hidden = true; render(); };
    sock.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      onMessage(m);
    };
    sock.onclose = async (ev) => {
      if (ws !== sock) return;
      if (replaced || ev.code === 4001) return;
      state = null;
      if (!opened || ev.code === 4003) {
        try {
          const r = await fetch(url('/api/me'), { credentials: 'same-origin' });
          if (r.status === 401) { user = null; authMsg = T('err.relogin'); netEl.hidden = true; render(); return; }
        } catch { /* Server nicht erreichbar */ }
      }
      netEl.textContent = T('ui.netLost');
      netEl.hidden = false;
      reconnectTimer = setTimeout(connect, 1500);
    };
  }

  async function api(path, body) {
    const r = await fetch(url(path), {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let data = null;
    try { data = await r.json(); } catch { /* leer */ }
    return { status: r.status, data };
  }

  async function boot() {
    try {
      const r = await api('/api/me');
      if (r.status === 200) user = r.data.user;
    } catch { /* offline */ }
    booted = true;
    if (user) connect();
    render();
  }

  async function submitAuth(form) {
    if (busy) return;
    const username = form.username.value.trim();
    const password = form.password.value;
    if (authMode === 'register' && password !== form.password2.value) { authMsg = T('err.pwMismatch'); return render(username); }
    busy = true;
    authMsg = '';
    render(username);
    try {
      const r = await api(authMode === 'register' ? '/api/register' : '/api/login', { username, password });
      if (r.status === 200) {
        user = r.data.user;
        replaced = false;
        authMsg = '';
        busy = false;
        connect();
        return render();
      }
      authMsg = srv(r.data, T('err.generic'));
    } catch { authMsg = T('err.noConnection'); }
    busy = false;
    render(username);
  }

  async function logout() {
    try { await api('/api/logout', {}); } catch { /* trotzdem */ }
    user = null; state = null; authMsg = ''; authMode = 'login';
    const old = ws;
    ws = null;
    if (old) old.close();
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
    const reg = authMode === 'register';
    const prev = document.getElementById('username');
    const name = keepName ?? (prev ? prev.value : '');
    root.innerHTML = `
      <section class="start card-panel">
        <h1 class="logo">Hokm</h1>
        <p class="sub">${T('ui.sub')}</p>
        ${gamesHTML()}
        <div class="authtop">${langHTML()}</div>
        <div class="tabs" role="tablist">
          <button type="button" class="tab ${reg ? '' : 'on'}" data-mode="login" role="tab" aria-selected="${!reg}">${T('ui.login')}</button>
          <button type="button" class="tab ${reg ? 'on' : ''}" data-mode="register" role="tab" aria-selected="${reg}">${T('ui.register')}</button>
        </div>
        <form id="authform" class="stack" autocomplete="on" novalidate>
          <div>
            <label class="hint" for="username">${T('ui.username')}</label>
            <input id="username" name="username" type="text" maxlength="16" value="${esc(name)}" autocomplete="username" autocapitalize="none" spellcheck="false" required>
            ${reg ? `<small class="fine">${T('ui.usernameHelp')}</small>` : ''}
          </div>
          <div>
            <label class="hint" for="password">${T('ui.password')}</label>
            <input id="password" name="password" type="password" maxlength="128" autocomplete="${reg ? 'new-password' : 'current-password'}" required>
            ${reg ? `<small class="fine">${T('ui.passwordHelp')}</small>` : ''}
          </div>
          ${reg ? `<div><label class="hint" for="password2">${T('ui.password2')}</label>
            <input id="password2" name="password2" type="password" maxlength="128" autocomplete="new-password" required></div>` : ''}
          <p class="formerr" role="alert" ${authMsg ? '' : 'hidden'}>${esc(authMsg)}</p>
          <button class="btn big" type="submit" ${busy ? 'disabled' : ''}>${busy ? T('ui.wait') : reg ? T('ui.createAccount') : T('ui.login')}</button>
        </form>
        ${rulesHTML()}
        <p class="legal">${T('ui.legal')}</p>
      </section>`;
    root.querySelectorAll('[data-mode]').forEach((b) => {
      b.onclick = () => { const v = document.getElementById('username').value; authMode = b.dataset.mode; authMsg = ''; renderAuth(v); };
    });
    bindLang();
    document.getElementById('authform').onsubmit = (e) => { e.preventDefault(); submitAuth(e.target); };
    const first = document.getElementById(name ? 'password' : 'username');
    if (first && !busy) first.focus();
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
      <div class="userbar"><span>${T('ui.loggedIn', { name: '' }).replace(/\s*$/, '')} <b>${esc(user.username)}</b></span>
        <span class="userright">${langHTML()}<button class="btn ghost small" id="logout">${T('ui.logout')}</button></span></div>
      ${gamesHTML()}
      <h2>${T('ui.tables')}</h2>
      <p class="hint">${T('ui.tablesHint')}</p>
      <div class="tables">${cards}</div>
      ${rulesHTML()}
    </section>`;
    bindLang();
    document.getElementById('logout').onclick = logout;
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

  function seatHTML(i) {
    const s = state.seats[i];
    const p = pos(i);
    if (!s) return `<div class="seat p${p} empty"><div class="nm">${T('ui.empty')}</div></div>`;
    const tags = [];
    if (i === state.hakem) tags.push(`<span class="hk" title="${T('ui.hakem')}">♛ ${T('ui.hakem')}</span>`);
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
    if (st.me === st.hakem) tags.push(`<span class="hk">♛ ${T('ui.hakem')}</span>`);
    return `<div class="me-wrap ${st.me === st.hakem ? 'hakem' : ''}">${top}<div class="hand">${hand}</div><div class="sub2 hint">${esc(user.username)} ${tags.join(' ')}</div></div>`;
  }

  function renderTable() {
    const st = state;
    const trumpTxt = st.trump >= 0 ? `${T('ui.trump')}: ${suitHTML(st.trump)} ${T('ui.suit' + st.trump)}` : T('ui.noTrump');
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
        <span class="trumpbadge">${trumpTxt}</span>
        <span class="userright">${bots}${langHTML()}</span>
      </div>
      <div class="felt">${seats}${centerHTML()}${meHTML()}</div>
      <div class="log" id="log">${st.log.map((l) => `<div>${esc(logLine(l))}</div>`).join('')}</div>
      ${rulesHTML()}
    </section>`;
    bindLang();
    const log = document.getElementById('log');
    if (log) log.scrollTop = log.scrollHeight;
    document.getElementById('leave').onclick = () => send({ t: 'leave' });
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
