/* HETA BOMBEN – partyspel som körs helt i mobilerna.
 * En mobil skapar spelet (värd), de andra ansluter direkt till den via WebRTC (PeerJS).
 * Värdens mobil håller i all spellogik, de andra visar bara det värden skickar.
 */
(() => {
  // ---------- inställningar ----------
  const LIVES = 3;
  const MIN_HOLD_MS = 1000;           // måste hålla bomben minst så här länge (säg ordet!)
  const FUSE_SCALE = Math.min(1, Math.max(0.1, parseFloat(new URLSearchParams(location.search).get('fuse')) || 1)); // bara för test
  const FUSE_MIN = 14 * FUSE_SCALE, FUSE_MAX = 32 * FUSE_SCALE;  // sekunder – hemlig stubin per runda
  const BOOM_PAUSE = 4200;             // ms efter smällen innan nästa runda
  const ID_PREFIX = 'hetabomben-v1-';
  const COLORS = ['#ff5a1f', '#39ff14', '#00e5ff', '#ffcc00', '#ff2e88', '#b26bff', '#5c8bff', '#00ffa3', '#ff9ee6', '#c6ff00', '#ffffff', '#ff7a00'];
  const EMOJIS = ['🦁', '🐺', '🦈', '🐗', '🦅', '🐍', '🦍', '🐻', '🦬', '🐉', '🦂', '🐊', '🦖', '🐙', '🦏', '🐆'];

  // ---------- hjälpare ----------
  const $ = (s) => document.querySelector(s);
  const app = $('#app');
  const qs = new URLSearchParams(location.search);
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} }
  };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rid = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
  const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const av = (p, size = 2.6) => `<span class="avatar" style="--c:${p.color};width:${size}rem;height:${size}rem;font-size:${size * 0.55}rem">${p.emoji}</span>`;
  const hearts = (n) => '❤️'.repeat(Math.max(0, n)) + '🖤'.repeat(Math.max(0, LIVES - n));
  const vib = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} };
  const flash = () => { const f = $('#flash'); f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); };
  const banner = (txt) => { const b = $('#banner'); b.textContent = txt || ''; b.classList.toggle('on', !!txt); };

  // PeerJS-server: standard = PeerJS gratis molntjänst. Kan överstyras med ?peerhost=…&peerport=…
  const PEER_OPTS = (() => {
    const o = { debug: 0, config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:global.stun.twilio.com:3478' }] } };
    if (qs.get('peerhost')) Object.assign(o, { host: qs.get('peerhost'), port: +(qs.get('peerport') || 9000), path: qs.get('peerpath') || '/', secure: qs.get('peersecure') === '1' });
    return o;
  })();

  let myToken = store.get('hb_token');
  if (!myToken) { myToken = rid(); store.set('hb_token', myToken); }

  // ---------- ljud ----------
  let actx = null;
  function audio() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) {} return actx; }
  function tone(freq, dur = 0.06, type = 'square', vol = 0.12) {
    const a = audio(); if (!a) return;
    const o = a.createOscillator(), g = a.createGain(); const t = a.currentTime;
    o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  function boomSound(vol = 0.6) {
    const a = audio(); if (!a) return;
    const len = a.sampleRate * 1.4; const buf = a.createBuffer(1, len, a.sampleRate); const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.5);
    const src = a.createBufferSource(); src.buffer = buf;
    const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    const g = a.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(a.destination); src.start();
    tone(70, 0.6, 'sine', vol * 0.8);
  }
  const whoosh = () => { tone(900, 0.05, 'sawtooth', 0.06); setTimeout(() => tone(500, 0.08, 'sawtooth', 0.05), 50); };

  // Tickande stubin (bara i mobilen som håller bomben)
  let tickTimer = null;
  function setTicking(on, heat) {
    clearTimeout(tickTimer); tickTimer = null;
    if (!on) return;
    const gap = [620, 400, 230, 120][heat] || 600;
    let hi = false;
    const loop = () => { hi = !hi; tone(hi ? 1500 : 1100, 0.035, 'square', 0.09 + heat * 0.03); tickTimer = setTimeout(loop, gap); };
    loop();
  }

  // Håll skärmen tänd
  let wakeLock = null;
  async function keepAwake() { try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => (wakeLock = null)); } } catch (e) {} }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { keepAwake(); if (role === 'client' && !connected) reconnect(); } });

  // =====================================================================
  //  VÄRD – all spellogik
  // =====================================================================
  class Host {
    constructor(code) {
      this.code = code;
      this.players = new Map(); // token -> spelare
      this.phase = 'lobby';
      this.deck = shuffle(CATEGORIES);
      this.round = 0;
      this.timer = null;
      this.heatTimer = null;
    }
    color() { const used = new Set([...this.players.values()].map((p) => p.color)); return COLORS.find((c) => !used.has(c)) || pick(COLORS); }
    emoji() { const used = new Set([...this.players.values()].map((p) => p.emoji)); return shuffle(EMOJIS).find((e) => !used.has(e)) || pick(EMOJIS); }

    join(token, name, conn) {
      let p = this.players.get(token);
      if (p) { p.conn = conn; p.connected = true; if (name) p.name = name; }
      else {
        name = String(name || '').trim().slice(0, 12) || 'Spelare';
        let base = name, n = 2;
        while ([...this.players.values()].some((x) => x.name.toLowerCase() === name.toLowerCase())) name = base + ' ' + n++;
        p = { id: token, name, color: this.color(), emoji: this.emoji(), lives: LIVES, connected: true, conn, booms: 0, passes: 0 };
        if (this.phase !== 'lobby') p.lives = 0; // kom in mitt i – får vänta till nästa match
        this.players.set(token, p);
      }
      this.send();
    }
    leave(conn) {
      for (const p of this.players.values()) if (p.conn === conn) { p.connected = false; p.conn = null; }
      if (this.phase === 'lobby') { for (const [k, p] of this.players) if (!p.connected && k !== myToken) this.players.delete(k); }
      if (this.phase === 'play') { const h = this.players.get(this.holder); if (h && !h.connected) this.passRandom(); }
      this.send();
    }
    alive() { return [...this.players.values()].filter((p) => p.lives > 0); }
    targetsFor(id) {
      const al = this.alive().filter((p) => p.connected && p.id !== id);
      if (al.length > 1 && this.from) return al.filter((p) => p.id !== this.from);
      return al;
    }

    start() {
      const ready = [...this.players.values()].filter((p) => p.connected);
      if (ready.length < 2) return;
      for (const p of this.players.values()) { p.lives = p.connected ? LIVES : 0; p.booms = 0; p.passes = 0; }
      this.round = 0; this.winner = null;
      this.newRound(pick(this.alive()).id);
    }
    newRound(starter) {
      clearTimeout(this.timer); clearInterval(this.heatTimer);
      if (!this.deck.length) this.deck = shuffle(CATEGORIES);
      this.round++;
      this.phase = 'play';
      this.category = this.deck.pop();
      this.holder = starter; this.from = null; this.holdSince = Date.now();
      this.fuse = (FUSE_MIN + Math.random() * (FUSE_MAX - FUSE_MIN)) * 1000;
      this.lit = Date.now(); this.heat = 0;
      this.heatTimer = setInterval(() => this.tick(), 150);
      this.send();
    }
    tick() {
      const f = (Date.now() - this.lit) / this.fuse;
      if (f >= 1) return this.explode();
      const heat = f < 0.45 ? 0 : f < 0.7 ? 1 : f < 0.88 ? 2 : 3;
      if (heat !== this.heat) { this.heat = heat; this.send(); }
    }
    throwTo(by, to) {
      if (this.phase !== 'play' || this.holder !== by) return;
      if (Date.now() - this.holdSince < MIN_HOLD_MS - 150) return;
      if (!this.targetsFor(by).some((p) => p.id === to)) return;
      this.players.get(by).passes++;
      this.from = by; this.holder = to; this.holdSince = Date.now();
      this.send();
    }
    passRandom() {
      const t = this.targetsFor(this.holder);
      if (!t.length) return;
      this.from = this.holder; this.holder = pick(t).id; this.holdSince = Date.now();
    }
    explode() {
      clearInterval(this.heatTimer);
      this.phase = 'boom';
      const v = this.players.get(this.holder);
      v.lives--; v.booms++;
      this.victim = v.id;
      this.send();
      this.timer = setTimeout(() => {
        const al = this.alive();
        if (al.length <= 1) { this.phase = 'end'; this.winner = al[0] ? al[0].id : null; return this.send(); }
        this.newRound(v.lives > 0 && v.connected ? v.id : pick(al.filter((p) => p.connected) .length ? al.filter((p) => p.connected) : al).id);
      }, BOOM_PAUSE);
    }
    toLobby() { clearTimeout(this.timer); clearInterval(this.heatTimer); this.phase = 'lobby'; for (const p of this.players.values()) p.lives = LIVES; this.send(); }

    view(token) {
      const players = [...this.players.values()].map((p) => ({ id: p.id, name: p.name, color: p.color, emoji: p.emoji, lives: p.lives, connected: p.connected, booms: p.booms, passes: p.passes }));
      const v = { t: 'state', phase: this.phase, code: this.code, me: token, host: myToken, players, round: this.round };
      if (this.phase === 'play' || this.phase === 'boom') {
        Object.assign(v, { holder: this.holder, from: this.from, category: this.category, heat: this.heat, victim: this.victim });
        if (token === this.holder && this.phase === 'play') {
          v.targets = this.targetsFor(token).map((p) => p.id);
          v.holdLeft = Math.max(0, MIN_HOLD_MS - (Date.now() - this.holdSince));
        }
      }
      if (this.phase === 'end') v.winner = this.winner;
      return v;
    }
    send() {
      for (const p of this.players.values()) {
        const v = this.view(p.id);
        if (p.id === myToken) setTimeout(() => onState(v), 0);
        else if (p.conn && p.conn.open) { try { p.conn.send(v); } catch (e) {} }
      }
    }
    onMsg(conn, m) {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'join') { conn._token = String(m.token || '').slice(0, 40); return this.join(conn._token, m.name, conn); }
      const tok = conn ? conn._token : myToken;
      if (m.t === 'throw') this.throwTo(tok, m.to);
    }
  }

  // =====================================================================
  //  NÄTVERK
  // =====================================================================
  let role = null;   // 'host' | 'client'
  let peer = null, conn = null, H = null, connected = false, joinCode = null, myName = '', retry = 0;

  function newCode() { const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; let c = ''; for (let i = 0; i < 4; i++) c += L[Math.floor(Math.random() * L.length)]; return c; }

  function createGame(name, tries = 0) {
    role = 'host'; myName = name; audio(); keepAwake();
    const code = newCode();
    renderMsg('Skapar spel…', '💣');
    peer = new Peer(ID_PREFIX + code.toLowerCase(), PEER_OPTS);
    peer.on('open', () => {
      H = new Host(code);
      H.join(myToken, name, null);
      history.replaceState(null, '', location.pathname + '?host=' + code + keepParams());
    });
    peer.on('connection', (c) => {
      c.on('data', (m) => H && H.onMsg(c, m));
      c.on('close', () => H && H.leave(c));
      c.on('error', () => H && H.leave(c));
    });
    peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) {} });
    peer.on('error', (e) => {
      if (e.type === 'unavailable-id' && tries < 5) { peer.destroy(); return createGame(name, tries + 1); }
      if (e.type === 'peer-unavailable') return;
      if (!H) renderHome('Kunde inte skapa spelet (' + e.type + '). Kolla internet och försök igen.');
    });
  }

  function keepParams() { const k = ['peerhost', 'peerport', 'peerpath', 'peersecure', 'fuse'].filter((x) => qs.get(x)).map((x) => `&${x}=${encodeURIComponent(qs.get(x))}`).join(''); return k; }

  function joinGame(code, name) {
    role = 'client'; joinCode = code.toUpperCase(); myName = name; audio(); keepAwake();
    store.set('hb_name', name);
    renderMsg('Ansluter till ' + joinCode + '…', '📡');
    if (!peer || peer.destroyed) {
      peer = new Peer(PEER_OPTS);
      peer.on('open', () => openConn());
      peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) {} });
      peer.on('error', (e) => {
        if (e.type === 'peer-unavailable') {
          if (!S) return renderJoin(joinCode, 'Hittar inget spel med koden ' + joinCode + '.');
          return scheduleReconnect();
        }
        if (!S) renderJoin(joinCode, 'Anslutningen misslyckades (' + e.type + ').');
        else scheduleReconnect();
      });
    } else openConn();
  }
  function openConn() {
    try { conn && conn.close(); } catch (e) {}
    conn = peer.connect(ID_PREFIX + joinCode.toLowerCase(), { reliable: true });
    conn.on('open', () => { connected = true; retry = 0; banner(''); conn.send({ t: 'join', token: myToken, name: myName }); });
    conn.on('data', (m) => { if (m && m.t === 'state') onState(m); });
    conn.on('close', () => { connected = false; scheduleReconnect(); });
    conn.on('error', () => { connected = false; scheduleReconnect(); });
  }
  let rTimer = null;
  function scheduleReconnect() {
    if (rTimer) return;
    banner('📡 Tappade anslutningen – försöker igen…');
    rTimer = setTimeout(() => { rTimer = null; reconnect(); }, Math.min(1000 + retry * 700, 5000));
  }
  function reconnect() {
    if (role !== 'client' || connected) return;
    retry++;
    if (!peer || peer.destroyed) return joinGame(joinCode, myName);
    if (peer.disconnected) { try { peer.reconnect(); } catch (e) {} }
    openConn();
  }
  function send(m) { if (role === 'host') H.onMsg(null, m); else if (conn && conn.open) conn.send(m); }

  // =====================================================================
  //  VY
  // =====================================================================
  let S = null, prev = null, holdTimer = null;

  function onState(st) {
    prev = S; S = st;
    const P = (id) => st.players.find((p) => p.id === id);
    const iHold = st.phase === 'play' && st.holder === st.me;
    const iHeld = prev && prev.phase === 'play' && prev.holder === prev.me;
    // händelser
    if (st.phase === 'play' && prev && (prev.holder !== st.holder || prev.round !== st.round)) {
      if (iHold) { vib([40, 30, 80]); whoosh(); }
      else if (prev.holder === st.me && prev.round === st.round) tone(300, 0.08, 'triangle', 0.08);
    }
    if (st.phase === 'boom' && (!prev || prev.phase !== 'boom')) {
      flash();
      if (st.victim === st.me) { boomSound(0.8); vib([400, 80, 400]); }
      else { boomSound(0.25); vib(120); }
    }
    if (st.phase === 'end' && (!prev || prev.phase !== 'end')) { tone(523, .15); setTimeout(() => tone(659, .15), 150); setTimeout(() => tone(784, .15), 300); setTimeout(() => tone(1046, .4), 450); }
    setTicking(iHold, st.heat || 0);
    render(iHold && !(iHeld && prev.round === st.round));
  }

  function render(incoming) {
    const st = S; const P = (id) => st.players.find((p) => p.id === id);
    const me = P(st.me);
    clearTimeout(holdTimer);
    document.body.dataset.phase = st.phase;
    if (st.phase === 'lobby') return renderLobby();
    if (st.phase === 'end') return renderEnd();

    const livesGrid = `<div class="lives">${st.players.filter((p) => p.lives > 0 || st.round > 0).map((p) => `<div class="life ${p.lives <= 0 ? 'dead' : ''} ${st.phase === 'play' && p.id === st.holder ? 'has' : ''}">${av(p, 1.9)}<span class="n">${esc(p.name)}</span><span>${p.lives > 0 ? hearts(p.lives) : '💀'}</span></div>`).join('')}</div>`;
    const cat = `<div class="cat"><small>KATEGORI</small><b>${esc(st.category)}</b></div>`;

    if (st.phase === 'boom') {
      const v = P(st.victim); const mine = st.victim === st.me;
      app.innerHTML = `<div class="screen ${mine ? 'boom-screen' : ''}"><div class="center">
        <div class="boomtxt">BOOM!</div>
        <div style="font-size:5rem">💥</div>
        ${mine ? `<div class="display" style="font-size:2.2rem">${v.lives > 0 ? 'DU SPRÄNGDES!' : 'DU ÄR UTE! 💀'}</div><div class="hearts">${hearts(v.lives)}</div>`
               : `${av(v, 5)}<div class="display" style="font-size:2.4rem">${esc(v.name)} SPRÄNGDES!</div><div class="hearts">${v.lives > 0 ? hearts(v.lives) : '💀 UTE'}</div>`}
        <div class="muted">${me && me.lives <= 0 && !mine ? 'Du är ute. Hata från sidlinjen.' : 'Ny kategori kommer…'}</div>
      </div></div>`;
      return;
    }

    // play
    if (st.holder === st.me) {
      const heat = st.heat || 0;
      const targets = st.targets.map(P).filter(Boolean);
      const locked = st.holdLeft > 0;
      app.innerHTML = `<div class="screen holder-screen h${heat} ${incoming ? 'incoming' : ''}">
        ${cat}
        <div class="center" style="gap:.4rem"><div class="bigbomb">💣</div><div class="say">${locked ? 'SÄG ETT ORD HÖGT!' : 'KASTA! 👇'}</div></div>
        <div class="hint">${locked ? 'Säg ordet…' : 'Tryck på en kompis för att kasta'}</div>
        <div class="targets">${targets.map((p) => `<button class="target" style="--c:${p.color}" data-to="${p.id}" ${locked ? 'disabled' : ''}>${av(p, 2.8)}<span class="n">${esc(p.name)}</span></button>`).join('')}</div>
      </div>`;
      app.querySelectorAll('[data-to]').forEach((b) => b.addEventListener('click', () => {
        app.querySelectorAll('[data-to]').forEach((x) => (x.disabled = true));
        vib(30); whoosh(); setTicking(false);
        send({ t: 'throw', to: b.dataset.to });
      }));
      if (locked) holdTimer = setTimeout(() => {
        app.querySelectorAll('[data-to]').forEach((x) => (x.disabled = false));
        const s = app.querySelector('.say'); if (s) s.textContent = 'KASTA! 👇';
        const h = app.querySelector('.hint'); if (h) h.textContent = 'Tryck på en kompis för att kasta';
      }, st.holdLeft);
      return;
    }

    const h = P(st.holder);
    app.innerHTML = `<div class="screen">
      ${cat}
      <div class="center"><div class="who"><div class="minibomb">💣</div>${av(h, 6)}<div class="nm" style="color:${h.color}">${esc(h.name)}</div><div class="muted">har bomben – ${me && me.lives > 0 ? 'håll dig redo!' : 'du är ute 💀'}</div></div></div>
      ${livesGrid}
    </div>`;
  }

  function renderLobby() {
    const st = S; const isHost = st.me === st.host;
    const url = location.origin + location.pathname + '?c=' + st.code + keepParams();
    let qrSvg = '';
    try { const q = qrcode(0, 'M'); q.addData(url); q.make(); qrSvg = q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); } catch (e) {}
    const plist = `<div class="plist">${st.players.map((p) => `<div class="pchip ${p.connected ? '' : 'off'}" style="--c:${p.color}">${av(p, 2)} ${esc(p.name)}${p.id === st.me ? ' (du)' : ''}</div>`).join('')}</div>`;
    const n = st.players.filter((p) => p.connected).length;
    if (isHost) {
      app.innerHTML = `<div class="screen">
        <div class="logo" style="font-size:2.6rem"><span class="a">HETA </span><span class="b">BOMBEN</span> <span class="bomb">💣</span></div>
        <div class="center" style="flex:none;gap:.6rem">
          <div class="qrbox"><small>SCANNA FÖR ATT VARA MED</small>${qrSvg}<small>ELLER KOD</small><div class="c">${st.code}</div></div>
        </div>
        ${plist}
        <div class="rules"><b>Regeln:</b> Säg ett ord i kategorin högt – tryck på en kompis för att kasta bomben. Smäller den hos dig förlorar du ett liv. Sist kvar vinner.</div>
        <button class="btn" id="start" ${n >= 2 ? '' : 'disabled'}>${n >= 2 ? `TÄND STUBINEN 🔥 (${n})` : 'VÄNTAR PÅ KOMPISAR…'}</button>
        <div class="muted" style="text-align:center;font-size:.85rem">Du är värd – håll skärmen igång under spelet.</div>
      </div>`;
      $('#start').onclick = () => { audio(); keepAwake(); H.start(); };
    } else {
      app.innerHTML = `<div class="screen"><div class="center">
        <div class="logo" style="font-size:2.6rem"><span class="a">HETA </span><span class="b">BOMBEN</span></div>
        <div class="display pulse" style="font-size:2.4rem">DU ÄR MED!</div>
        ${plist}
        <div class="rules"><b>Regeln:</b> Säg ett ord i kategorin högt – tryck på en kompis för att kasta bomben. Smäller den hos dig förlorar du ett liv. Sist kvar vinner.</div>
        <div class="muted">Väntar på att värden tänder stubinen… 🔥</div>
      </div></div>`;
    }
  }

  function renderEnd() {
    const st = S; const P = (id) => st.players.find((p) => p.id === id);
    const w = P(st.winner); const isHost = st.me === st.host;
    const most = [...st.players].sort((a, b) => b.passes - a.passes)[0];
    app.innerHTML = `<div class="screen"><div class="center">
      <div style="font-size:4.5rem">👑</div>
      ${w ? `${av(w, 7)}<div class="display" style="font-size:3rem;color:${w.color}">${esc(w.name)} VANN!</div>` : '<div class="display" style="font-size:3rem">INGEN ÖVERLEVDE</div>'}
      <div class="muted">${st.me === st.winner ? 'Sist kvar. Det får du höra om länge.' : 'Revansch?'}</div>
      ${most && most.passes ? `<div class="rules" style="text-align:center">🏃 <b>${esc(most.name)}</b> kastade bomben flest gånger (${most.passes})</div>` : ''}
      ${isHost ? '<button class="btn" id="again">KÖR IGEN 🔥</button><button class="link" id="lobby">Tillbaka till lobbyn</button>' : '<div class="muted">Värden kan starta en ny runda.</div>'}
    </div></div>`;
    if (isHost) { $('#again').onclick = () => H.start(); $('#lobby').onclick = () => H.toLobby(); }
  }

  function renderMsg(txt, icon) { app.innerHTML = `<div class="screen"><div class="center"><div style="font-size:4rem" class="pulse">${icon || '💣'}</div><div class="display" style="font-size:2rem">${esc(txt)}</div></div></div>`; }

  function renderHome(err) {
    const name = store.get('hb_name') || '';
    app.innerHTML = `<div class="screen"><div class="center" style="gap:.9rem">
      <div class="logo" style="font-size:5.2rem"><span class="a">HETA</span><br><span class="b">BOMBEN</span><br><span class="bomb">💣</span></div>
      <div class="muted" style="margin-bottom:.6rem">Säg ett ord. Kasta bomben. Överlev.</div>
      <div class="lbl" style="align-self:flex-start">DITT NAMN</div>
      <input class="field" id="name" maxlength="12" autocomplete="off" placeholder="t.ex. Kalle" value="${esc(name)}">
      <div class="err">${esc(err || '')}</div>
      <button class="btn" id="create">SKAPA SPEL</button>
      <button class="btn alt" id="join">GÅ MED I SPEL</button>
    </div></div>`;
    const nm = () => { const v = $('#name').value.trim(); if (!v) { $('.err').textContent = 'Skriv ditt namn först.'; $('#name').focus(); return null; } store.set('hb_name', v); return v; };
    $('#create').onclick = () => { const n = nm(); if (n) createGame(n); };
    $('#join').onclick = () => { const n = nm(); if (n) renderJoin('', ''); };
  }

  function renderJoin(code, err) {
    const name = store.get('hb_name') || '';
    app.innerHTML = `<div class="screen"><div class="center" style="gap:.9rem">
      <div class="logo" style="font-size:3.6rem"><span class="a">HETA </span><span class="b">BOMBEN</span></div>
      <div class="lbl" style="align-self:flex-start">KOD</div>
      <input class="field code" id="code" maxlength="4" autocomplete="off" autocapitalize="characters" placeholder="ABCD" value="${esc(code || '')}">
      <div class="lbl" style="align-self:flex-start">DITT NAMN</div>
      <input class="field" id="name" maxlength="12" autocomplete="off" placeholder="t.ex. Kalle" value="${esc(name)}">
      <div class="err">${esc(err || '')}</div>
      <button class="btn" id="go">KÖR 💣</button>
      <button class="link" id="back">Skapa eget spel i stället</button>
    </div></div>`;
    const go = () => {
      const c = $('#code').value.trim().toUpperCase(), n = $('#name').value.trim();
      if (c.length !== 4 || !n) { $('.err').textContent = 'Fyll i kod (4 bokstäver) och namn.'; return; }
      joinGame(c, n);
    };
    $('#go').onclick = go;
    $('#name').onkeydown = (e) => { if (e.key === 'Enter') go(); };
    $('#back').onclick = () => { history.replaceState(null, '', location.pathname + (keepParams() ? '?' + keepParams().slice(1) : '')); renderHome(); };
    if (!code) $('#code').focus(); else if (!name) $('#name').focus();
  }

  // Varna värden innan sidan stängs
  window.addEventListener('beforeunload', (e) => { if (role === 'host' && H && H.players.size > 1) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- start ----------
  if (typeof Peer === 'undefined') { app.innerHTML = '<div class="screen"><div class="center"><div class="display" style="font-size:2rem">Kunde inte ladda spelet</div><div class="muted">Kolla internetanslutningen och ladda om.</div></div></div>'; return; }
  const c = (qs.get('c') || '').toUpperCase();
  if (c) renderJoin(c, '');
  else renderHome();
})();
