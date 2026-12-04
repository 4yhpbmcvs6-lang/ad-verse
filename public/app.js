'use strict';
/* AD-VERSE — cliente. Todo el estado de la partida llega del servidor (SSE). */

const $ = (s, r = document) => r.querySelector(s);
const app = $('#app');
const COLORS = ['rojo', 'azul', 'verde', 'amarillo'];
const CN = { rojo: 'Rojo', azul: 'Azul', verde: 'Verde', amarillo: 'Amarillo' };
const CAT = { rojo: 'Formatos publicitarios', azul: 'Segmentación publicitaria', verde: 'Ubicación y experiencia de usuario', amarillo: 'Estrategia publicitaria' };
const CAT_ICON = { rojo: '📢', azul: '🎯', verde: '🧭', amarillo: '♟️' };
const SPECIAL = {
  detective: { n: 'Detective', i: '🔍', d: 'Identificad el formato publicitario de una web ficticia' },
  target: { n: 'Target', i: '🏹', d: 'Descubrid a qué público va dirigido el anuncio' },
  estrategia: { n: 'Estrategia', i: '♟️', d: 'Elegid un formato para una marca y justificadlo' },
  comparacion: { n: 'Comparación', i: '⚖️', d: 'Publicidad en ordenador frente a móvil' },
  sorpresa: { n: 'Publicidad sorpresa', i: '🎁', d: 'Analizad una situación ficticia de una página web' },
  desafio: { n: 'Desafío', i: '⚔️', d: 'Retad a otro equipo con una pregunta difícil' },
};
const LEVEL = { 1: 'Fácil ★', 2: 'Intermedio ★★', 3: 'Difícil ★★★' };
const levelFor = (v) => (v <= 3 ? 1 : v <= 6 ? 2 : 3);

const S = {
  session: loadSession(), state: null, es: null, offset: 0, seenEv: -1,
  lastTop: null, handIds: null, modalKey: null, pick: null, lastTurnKey: null, finalShown: false,
};

/* ---------------- utilidades ---------------- */
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function loadSession() { try { return JSON.parse(sessionStorage.getItem('adverse') || 'null'); } catch { return null; } }
function saveSession(s) { S.session = s; if (s) sessionStorage.setItem('adverse', JSON.stringify(s)); else sessionStorage.removeItem('adverse'); }
const hostToken = (code) => localStorage.getItem('adverse_host_' + code) || '';
const serverNow = () => Date.now() + S.offset;
function mmss(ms) { ms = Math.max(0, ms); const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
async function api(path, body = {}, method = 'POST') {
  const opt = method === 'GET' ? {} : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  let r;
  try { r = await fetch(path, opt); } catch { throw new Error('Sin conexión con el servidor'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Error de conexión');
  return data;
}
function toast(msg, bad = false) {
  const t = document.createElement('div');
  t.className = 'toast' + (bad ? ' bad' : '');
  t.textContent = msg;
  $('#toast-root').appendChild(t);
  setTimeout(() => t.remove(), 3200);
}
async function act(type, extra = {}) {
  const s = S.session;
  try { await api('/api/action', { code: s.code, token: s.token, type, ...extra }); }
  catch (e) { toast(e.message, true); }
}
let audio;
function beep(freq = 660, dur = 0.15, n = 1) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    for (let i = 0; i < n; i++) {
      const o = audio.createOscillator(); const g = audio.createGain();
      o.frequency.value = freq; o.type = 'square'; g.gain.value = 0.05;
      o.connect(g); g.connect(audio.destination);
      const t0 = audio.currentTime + i * (dur + 0.08);
      o.start(t0); o.stop(t0 + dur);
    }
  } catch { /* sin audio */ }
}

/* ---------------- logotipo y cartas ---------------- */
function logoSVG(cls = '') {
  return `<svg class="logo ${cls}" viewBox="0 0 640 300" role="img" aria-label="AD-VERSE">
    <g transform="rotate(-16 140 150)"><rect x="70" y="40" width="120" height="180" rx="18" fill="#fff"/><rect x="78" y="48" width="104" height="164" rx="13" fill="#1f7fe0"/></g>
    <g transform="rotate(14 500 150)"><rect x="440" y="40" width="120" height="180" rx="18" fill="#fff"/><rect x="448" y="48" width="104" height="164" rx="13" fill="#2fb14a"/></g>
    <g transform="rotate(4 520 140)"><rect x="470" y="60" width="110" height="165" rx="16" fill="#fff"/><rect x="477" y="67" width="96" height="151" rx="12" fill="#ffd21f"/></g>
    <g transform="rotate(-7 320 150)">
      <ellipse cx="320" cy="150" rx="300" ry="122" fill="#000"/>
      <ellipse cx="320" cy="150" rx="286" ry="108" fill="#e8312f"/>
      <ellipse cx="320" cy="150" rx="262" ry="88" fill="none" stroke="#ffd21f" stroke-width="5" stroke-dasharray="14 10" opacity=".9"/>
      <text x="320" y="190" text-anchor="middle" textLength="470" lengthAdjust="spacingAndGlyphs" font-family="Lilita One, Arial Black, Impact, sans-serif" font-size="128" fill="#ffd21f" stroke="#000" stroke-width="14" paint-order="stroke" stroke-linejoin="round">AD-VERSE</text>
      <text x="320" y="232" text-anchor="middle" textLength="380" lengthAdjust="spacingAndGlyphs" font-family="Nunito, Arial, sans-serif" font-weight="900" font-size="21" fill="#fff">EL UNO DE LA PUBLICIDAD DIGITAL</text>
    </g></svg>`;
}
function cardHTML(c, cls = '', chosen = null) {
  if (!c) return '';
  const col = c.color ? 'c-' + c.color : 'c-negro';
  let big = '', corner = '', lab = '', ico = '', lv = '', emo = false, wild = false;
  if (c.kind === 'num') { big = c.value; corner = c.value; lab = c.label; ico = c.icon; lv = LEVEL[levelFor(c.value)].split(' ')[1]; }
  else if (c.kind === 'draw2') { big = '+2'; corner = '+2'; lab = 'Roba dos'; }
  else if (c.kind === 'skip') { big = '⊘'; corner = '⊘'; lab = 'Salto'; }
  else if (c.kind === 'reverse') { big = '⇄'; corner = '⇄'; lab = 'Reversa'; }
  else if (c.kind === 'wild') { big = '✦'; corner = '✦'; lab = 'Comodín'; wild = true; }
  else if (c.kind === 'wild4') { big = '+4'; corner = '+4'; lab = 'Comodín +4'; wild = true; }
  else if (SPECIAL[c.kind]) { big = SPECIAL[c.kind].i; emo = true; corner = '+3'; lab = SPECIAL[c.kind].n; wild = c.kind === 'desafio'; }
  const ch = chosen && !c.color ? ' chosen-' + chosen : '';
  return `<div class="card ${col} ${wild ? 'wildc' : ''} ${cls}${ch}" data-id="${esc(c.id)}" title="${esc(lab)}">
    <div class="face"></div>
    <span class="corner tl">${esc(corner)}</span>${ico ? `<span class="ico">${ico}</span>` : ''}
    ${lv ? `<span class="lv">${lv}</span>` : ''}
    <div class="oval"><span class="${emo ? 'emo' : 'big'}">${esc(big)}</span></div>
    <span class="lab ${String(lab).length > 11 ? 'long' : ''}">${esc(lab)}</span>
    <span class="corner br">${esc(corner)}</span></div>`;
}
const backHTML = (cls = 'sm') => `<div class="card back ${cls}"><div class="face"></div><div class="oval"><span class="big">AD</span></div></div>`;
function backsHTML(n, max = 12) {
  let h = '';
  for (let i = 0; i < Math.min(n, max); i++) h += backHTML('mini');
  return h + (n > max ? `<b style="margin-left:22px">+${n - max}</b>` : '');
}

/* ---------------- fondo ---------------- */
(function bg() {
  const r = $('#bg-cards');
  for (let i = 0; i < 12; i++) {
    const s = document.createElement('span');
    s.className = 'c-' + COLORS[i % 4];
    s.style.left = (i * 8.5 + Math.random() * 4) + '%';
    s.style.animationDelay = (-Math.random() * 18) + 's';
    s.style.animationDuration = (14 + Math.random() * 10) + 's';
    r.appendChild(s);
  }
})();

/* ---------------- modales locales ---------------- */
function localModal(html, color = '') {
  closeLocal();
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.id = 'local-modal';
  bg.innerHTML = `<div class="modal ${color}">${html}</div>`;
  bg.addEventListener('click', (e) => { if (e.target === bg || e.target.closest('[data-close]')) closeLocal(); });
  document.body.appendChild(bg);
  return bg;
}
function closeLocal() { const m = $('#local-modal'); if (m) m.remove(); }

const HOW = `<button class="btn small ghost close" data-close>✕</button>
<h2>🎮 Cómo jugar</h2>
<ol class="rules" style="line-height:1.6">
<li><b>Un ordenador crea la partida</b> («CREAR PARTIDA») y aparece un <b>código</b> de 5 caracteres.</li>
<li><b>Cada equipo</b> abre AD-VERSE en su ordenador, pulsa «UNIRSE A UNA PARTIDA», escribe el código y elige nombre, color e integrantes (de 2 a 6).</li>
<li>Abrid la <b>pantalla de presentador</b> en el ordenador del proyector (o en otra pestaña) para que toda la clase vea el marcador.</li>
<li>Con los cuatro equipos dentro, el anfitrión pulsa <b>«INICIAR PARTIDA»</b>: arranca el cronómetro de 10:00 y se reparten 7 cartas.</li>
<li>En vuestro turno, jugad una carta que coincida en <b>color</b> o <b>símbolo</b> con la carta central, o un comodín. Si no podéis, <b>robad</b>.</li>
<li>Las cartas de número y las especiales abren una <b>pregunta</b>: debatid en equipo y el <b>portavoz</b> que indique la pantalla da la respuesta.</li>
<li>Gana quien se quede sin cartas. Si se acaba el tiempo, gana quien tenga <b>más puntos</b>.</li>
</ol>`;
const RULES = `<button class="btn small ghost close" data-close>✕</button>
<h2>📜 Reglas</h2>
<ul class="rules">
<li><b>Colores = categorías:</b> 🟥 Formatos publicitarios · 🟦 Segmentación · 🟩 Ubicación y experiencia de usuario · 🟨 Estrategia.</li>
<li><b>Número = dificultad:</b> 0-3 fácil ★ · 4-6 intermedio ★★ · 7-9 difícil ★★★.</li>
<li><b>Jugar:</b> carta del mismo color o el mismo número/símbolo que la carta central, o un comodín. Si no tenéis ninguna, robad una carta (una por turno); si sirve, podéis jugarla; si no, pasad.</li>
<li><b>+2:</b> el siguiente equipo roba 2 y pierde el turno. <b>Salto:</b> el siguiente pierde el turno. <b>Reversa:</b> cambia el sentido. <b>Comodín:</b> elegís color. <b>+4:</b> elegís color, el siguiente roba 4 y pierde el turno; <b>solo si no tenéis cartas del color actual</b>. Las cartas +2 y +4 <b>no se acumulan</b>.</li>
<li><b>¡UNO!:</b> cuando os queden 2 cartas, pulsad «¡UNO!» antes de jugar la penúltima. Si no, robáis 2 de penalización.</li>
<li><b>Cartas especiales (+3):</b> 🔍 Detective · 🏹 Target · ♟️ Estrategia · ⚖️ Comparación · 🎁 Publicidad sorpresa · ⚔️ Desafío (retáis a otro equipo: si falla, ganáis +3; si acierta, gana +2).</li>
<li><b>Puntos:</b> respuesta correcta +2 · reto especial superado +3 · respuesta incorrecta 0.</li>
<li><b>Portavoces:</b> el sistema elige quién responde cada vez, sin repetir hasta que haya participado todo el equipo.</li>
<li><b>Tiempo:</b> 10:00 en total (1:00 preparación · 7:00 juego · 2:00 cierre y clasificación). Cada turno: 15 s para jugar y 15 s para debatir y responder. Avisos a los 5:00, 2:00 y 0:30.</li>
<li><b>Final:</b> gana el equipo que se quede sin cartas; si nadie lo consigue, el que más puntos tenga. Empate: más respuestas correctas y, después, mayor participación.</li>
</ul>`;

/* ---------------- pantallas de inicio ---------------- */
function goHome(msg) {
  if (S.es) { S.es.close(); S.es = null; }
  saveSession(null);
  S.state = null; S.modalKey = null; S.finalShown = false;
  $('#modal-root').innerHTML = '';
  closeLocal();
  history.replaceState(null, '', '/');
  renderHome();
  if (msg) toast(msg, true);
}
function setView(name, html) { const changed = app.dataset.view !== name; const y = window.scrollY; app.dataset.view = name; app.innerHTML = html; window.scrollTo(0, changed ? 0 : y); }

function renderHome() {
  const demo = [{ color: 'rojo', kind: 'num', value: 7, label: 'Banner', icon: '🖼️', id: 'a' }, { color: 'azul', kind: 'target', id: 'b' }, { color: 'verde', kind: 'reverse', id: 'c' }, { color: null, kind: 'wild4', id: 'd' }];
  setView('home', `<section class="home"><div class="home-inner">
    ${logoSVG()}
    <p class="slogan">«Juega, descubre y domina la publicidad digital»</p>
    <div class="home-grid">
      <button class="btn big c-rojo" id="b-create">CREAR PARTIDA</button>
      <button class="btn big c-azul" id="b-join">UNIRSE A UNA PARTIDA</button>
      <button class="btn c-verde" id="b-how">CÓMO JUGAR</button>
      <button class="btn c-amarillo" id="b-rules">REGLAS</button>
    </div>
    <div class="home-cards">${demo.map((c, i) => cardHTML(c, 'md').replace('class="card', `style="--rot:${(i - 1.5) * 7}deg" class="card`)).join('')}</div>
    <p class="foot-note">4 equipos · 1 ordenador por equipo · pantalla de presentador · 10 minutos</p>
  </div></section>`);
  $('#b-create').onclick = createGame;
  $('#b-join').onclick = () => renderJoin();
  $('#b-how').onclick = () => localModal(HOW, 'c-verde');
  $('#b-rules').onclick = () => localModal(RULES, 'c-amarillo');
}

async function createGame() {
  try {
    const r = await api('/api/create');
    localStorage.setItem('adverse_host_' + r.code, r.hostToken);
    renderCreated(r.code);
  } catch (e) { toast(e.message, true); }
}
function renderCreated(code) {
  setView('created', `<div class="screen">
    <div class="topnav">${logoSVG('sm')}<button class="btn small ghost" id="b-back">← Inicio</button></div>
    <div class="panel center">
      <p class="muted">PARTIDA CREADA · CÓDIGO DE ACCESO</p>
      <div class="code-big">${code}</div>
      <p>Los otros equipos deben pulsar <b>«UNIRSE A UNA PARTIDA»</b> e introducir este código.<br>Desde este ordenador podréis <b>iniciar la partida</b> cuando estén los cuatro.</p>
      <h2 style="margin:1.2rem 0 .8rem">¿Qué será este ordenador?</h2>
      <div class="two">
        <button class="choice c-rojo" id="b-as-team"><span class="ic">🃏</span><span class="t">Un equipo</span><span class="muted">Configurad vuestro equipo y jugad desde aquí.</span></button>
        <button class="choice c-azul" id="b-as-pres"><span class="ic">📽️</span><span class="t">Pantalla de presentador</span><span class="muted">Para el proyector: marcador, turnos y cronómetro. No muestra cartas privadas.</span></button>
      </div>
    </div></div>`);
  $('#b-back').onclick = () => goHome();
  $('#b-as-team').onclick = async () => { try { const r = await api('/api/room?code=' + code, {}, 'GET'); renderTeamForm(code, r.free); } catch (e) { toast(e.message, true); } };
  $('#b-as-pres').onclick = () => startPresenter(code);
}

function renderJoin(prefill = '') {
  setView('join', `<div class="screen" style="max-width:620px">
    <div class="topnav">${logoSVG('sm')}<button class="btn small ghost" id="b-back">← Inicio</button></div>
    <form class="panel center" id="f-join">
      <h2 style="margin-bottom:1rem">Unirse a una partida</h2>
      <div class="field"><label for="code">Código de partida</label>
      <input class="input code" id="code" maxlength="5" autocomplete="off" spellcheck="false" value="${esc(prefill)}" placeholder="·····" required></div>
      <p class="err" id="err"></p>
      <button class="btn big c-azul" type="submit">ENTRAR</button>
    </form></div>`);
  $('#b-back').onclick = () => goHome();
  const inp = $('#code');
  inp.focus();
  inp.oninput = () => { inp.value = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); };
  $('#f-join').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('/api/room?code=' + encodeURIComponent(inp.value), {}, 'GET');
      renderJoinChoice(r);
    } catch (er) { $('#err').textContent = er.message; $('#f-join').classList.add('shake'); setTimeout(() => $('#f-join')?.classList.remove('shake'), 400); }
  };
}
function renderJoinChoice(r) {
  const canTeam = r.status === 'lobby' && r.free.length;
  setView('choice', `<div class="screen">
    <div class="topnav">${logoSVG('sm')}<button class="btn small ghost" id="b-back">← Inicio</button></div>
    <div class="panel center"><p class="muted">PARTIDA</p><div class="code-big" style="font-size:3.4rem">${r.code}</div>
    <h2 style="margin:1rem 0 .8rem">¿Cómo entráis?</h2>
    <div class="two">
      <button class="choice c-rojo" id="b-as-team" ${canTeam ? '' : 'disabled'}><span class="ic">🃏</span><span class="t">Como equipo</span>
      <span class="muted">${canTeam ? `Colores libres: ${r.free.map((c) => CN[c]).join(', ')}` : r.status === 'lobby' ? 'Ya están los cuatro equipos.' : 'La partida ya ha empezado.'}</span></button>
      <button class="choice c-azul" id="b-as-pres"><span class="ic">📽️</span><span class="t">Pantalla de presentador</span><span class="muted">Para proyectar en clase.</span></button>
    </div></div></div>`);
  $('#b-back').onclick = () => goHome();
  $('#b-as-team').onclick = () => renderTeamForm(r.code, r.free);
  $('#b-as-pres').onclick = () => startPresenter(r.code);
}

function renderTeamForm(code, free) {
  let n = 3;
  let color = free[0];
  const draw = () => {
    const names = [...document.querySelectorAll('.mem-in')].map((i) => i.value);
    $('#count').textContent = n;
    $('#members').innerHTML = Array.from({ length: n }, (_, i) =>
      `<input class="input mem-in" maxlength="20" placeholder="Integrante ${i + 1}" value="${esc(names[i] || '')}" required>`).join('');
  };
  setView('form', `<div class="screen" style="max-width:820px">
    <div class="topnav">${logoSVG('sm')}<button class="btn small ghost" id="b-back">← Inicio</button></div>
    <form class="panel" id="f-team">
      <h2 style="margin-bottom:1rem">Configurad vuestro equipo · Sala <span style="color:var(--amarillo)">${code}</span></h2>
      <div class="field"><label for="tname">Nombre del equipo</label><input class="input" id="tname" maxlength="24" placeholder="Ej.: Los Banners" required></div>
      <div class="field"><label>Color (equipo 1 rojo · 2 azul · 3 verde · 4 amarillo)</label>
        <div class="color-pick">${COLORS.map((c, i) => `<button type="button" class="c-${c} ${c === color ? 'sel' : ''}" data-c="${c}" ${free.includes(c) ? '' : 'disabled'}>${CN[c]}<br><small>Equipo ${i + 1}${free.includes(c) ? '' : ' · ocupado'}</small></button>`).join('')}</div></div>
      <div class="field"><label>Número de integrantes (2 a 6)</label>
        <div class="stepper"><button type="button" class="btn small ghost" id="minus">−</button><b id="count">${n}</b><button type="button" class="btn small ghost" id="plus">+</button></div></div>
      <div class="field"><label>Nombres de los integrantes</label><div class="members" id="members"></div></div>
      <p class="err" id="err"></p>
      <button class="btn big c-verde" type="submit">ENTRAR EN LA SALA</button>
    </form></div>`);
  draw();
  $('#b-back').onclick = () => goHome();
  $('#minus').onclick = () => { if (n > 2) { n--; draw(); } };
  $('#plus').onclick = () => { if (n < 6) { n++; draw(); } };
  document.querySelectorAll('.color-pick button').forEach((b) => {
    b.onclick = () => { color = b.dataset.c; document.querySelectorAll('.color-pick button').forEach((x) => x.classList.toggle('sel', x === b)); };
  });
  $('#f-team').onsubmit = async (e) => {
    e.preventDefault();
    const members = [...document.querySelectorAll('.mem-in')].map((i) => i.value.trim()).filter(Boolean);
    try {
      if (!color) throw new Error('No quedan colores libres');
      const r = await api('/api/join', { code, name: $('#tname').value, color, members });
      saveSession({ code, token: r.token, teamId: r.teamId, role: 'equipo' });
      connect();
    } catch (er) {
      $('#err').textContent = er.message;
      if (/color/i.test(er.message)) { try { const r2 = await api('/api/room?code=' + code, {}, 'GET'); renderTeamForm(code, r2.free); toast(er.message, true); } catch { /* */ } }
    }
  };
}
function startPresenter(code) {
  saveSession({ code, role: 'presentador' });
  connect();
}

/* ---------------- conexión en tiempo real ---------------- */
function connect() {
  const s = S.session;
  if (!s) return renderHome();
  if (S.es) S.es.close();
  S.seenEv = -1; S.modalKey = null; S.handIds = null; S.lastTop = null; S.finalShown = false;
  history.replaceState(null, '', `/?sala=${s.code}${s.role === 'presentador' ? '&vista=presentador' : ''}`);
  setView('loading', `<div class="home"><div class="center">${logoSVG('sm')}<h2 style="margin-top:1rem">Conectando con la sala ${esc(s.code)}…</h2></div></div>`);
  const q = new URLSearchParams({ code: s.code });
  if (s.token) q.set('token', s.token);
  const h = hostToken(s.code);
  if (h) q.set('host', h);
  const es = new EventSource('/api/stream?' + q);
  S.es = es;
  es.onmessage = (m) => { try { onState(JSON.parse(m.data)); } catch (e) { console.error(e); } };
  es.onerror = async () => {
    if (es.readyState === EventSource.CLOSED) {
      try { await api('/api/room?code=' + s.code, {}, 'GET'); }
      catch { return goHome('La partida ya no existe en el servidor'); }
      if (s.token) return goHome('Vuestro equipo ya no está en esta partida');
      setTimeout(connect, 2000);
    } else if (S.state) toast('Reconectando…', true);
  };
}

function onState(st) {
  if (st.kicked) return goHome('El anfitrión ha quitado a vuestro equipo de la sala');
  S.offset = st.serverNow - Date.now();
  const prev = S.state;
  S.state = st;
  processEvents(st, prev);
  if (st.status !== 'ended') S.finalShown = false;
  if (st.role === 'presentador') {
    if (st.status === 'lobby') renderPresLobby(st);
    else if (st.status === 'ended') renderFinal(st);
    else renderPresenter(st);
  } else {
    if (st.status === 'lobby') renderTeamLobby(st);
    else if (st.status === 'ended') renderFinal(st);
    else renderTeamGame(st);
  }
  syncModal(st);
  tickTimers();
}

/* ---------------- efectos ---------------- */
function fx(text, color = '', sub = '') {
  const d = document.createElement('div');
  d.className = 'fx ' + (color ? 'c-' + color : '');
  d.innerHTML = esc(text) + (sub ? `<small>${esc(sub)}</small>` : '');
  $('#fx-root').appendChild(d);
  setTimeout(() => d.remove(), 1700);
}
function warnBanner(text, red) {
  const d = document.createElement('div');
  d.className = 'warn-banner' + (red ? ' red' : '');
  d.textContent = text;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 5200);
}
function floatPoints(teamId, gain) {
  const el = document.querySelector(`[data-team="${teamId}"]`);
  const r = el ? el.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2, width: 0 };
  const d = document.createElement('div');
  d.className = 'float-pts';
  d.textContent = '+' + gain;
  d.style.left = (r.left + r.width / 2 - 20) + 'px';
  d.style.top = (r.top + 10) + 'px';
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 1700);
}
function processEvents(st, prev) {
  const evs = st.events || [];
  const maxId = evs.length ? evs[evs.length - 1].id : 0;
  if (S.seenEv < 0 || (prev && prev.code !== st.code)) { S.seenEv = maxId; return; }
  const teamName = (id) => st.teams[id]?.name || '';
  for (const e of evs) {
    if (e.id <= S.seenEv) continue;
    const col = e.teamId != null ? st.teams[e.teamId]?.color : '';
    switch (e.type) {
      case 'play':
        if (e.kind === 'draw2') fx('+2', e.card.color, 'el siguiente roba 2');
        else if (e.kind === 'wild4') fx('+4', st.currentColor, `color ${CN[st.currentColor]}`);
        else if (e.kind === 'skip') fx('¡SALTO!', e.card.color);
        else if (e.kind === 'reverse') fx('¡REVERSA!', e.card.color);
        else if (e.kind === 'wild') fx('¡COMODÍN!', st.currentColor, `color ${CN[st.currentColor]}`);
        else if (SPECIAL[e.kind]) fx(`${SPECIAL[e.kind].i} ${SPECIAL[e.kind].n.toUpperCase()}`, e.card.color || st.currentColor, 'reto especial +3');
        break;
      case 'uno': fx('¡UNO!', col, teamName(e.teamId)); beep(880, 0.12, 2); break;
      case 'last': fx('¡ÚLTIMA CARTA!', col, teamName(e.teamId)); beep(990, 0.1, 3); break;
      case 'penalty': fx('¡PENALIZACIÓN!', 'rojo', `${teamName(e.teamId)} roba 2 por no cantar UNO`); break;
      case 'right': if (e.gain) floatPoints(e.gainTeamId, e.gain); beep(1046, 0.1, 2); break;
      case 'wrong': if (e.gain) floatPoints(e.gainTeamId, e.gain); beep(220, 0.25); break;
      case 'warning': warnBanner(e.text, e.key !== 'warn5'); beep(e.key === 'warn30' ? 1200 : 760, 0.18, 3); break;
      case 'timeout': toast(e.text); break;
      case 'go': fx('¡A JUGAR!', st.teams[st.turn]?.color); break;
      case 'end': beep(523, 0.15, 4); break;
      case 'challenge': break;
      case 'join': case 'info': if (st.status === 'lobby') toast(e.text); break;
      default: break;
    }
  }
  S.seenEv = maxId;
}
function confetti() {
  const cv = $('#confetti');
  const ctx = cv.getContext('2d');
  cv.width = innerWidth; cv.height = innerHeight;
  const cols = ['#e8312f', '#1f7fe0', '#2fb14a', '#ffd21f', '#ffffff'];
  const P = Array.from({ length: 220 }, () => ({ x: Math.random() * cv.width, y: -20 - Math.random() * cv.height, w: 6 + Math.random() * 8, h: 10 + Math.random() * 10, vy: 2 + Math.random() * 4, vx: -2 + Math.random() * 4, r: Math.random() * 6, vr: -0.2 + Math.random() * 0.4, c: cols[Math.floor(Math.random() * cols.length)] }));
  const t0 = performance.now();
  (function frame(t) {
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (const p of P) {
      p.x += p.vx; p.y += p.vy; p.r += p.vr;
      if (p.y > cv.height + 20 && t - t0 < 4500) { p.y = -20; p.x = Math.random() * cv.width; }
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
    }
    if (t - t0 < 8000) requestAnimationFrame(frame); else ctx.clearRect(0, 0, cv.width, cv.height);
  })(t0);
}

/* ---------------- relojes ---------------- */
function clockInfo(st) {
  const now = serverNow();
  if (!st || !st.startAt) return { t: '10:00', lab: 'Sin empezar', cls: '' };
  if (st.status === 'ended' && st.final && st.final.reason !== 'tiempo') return { t: mmss(st.final.playedMs), lab: 'Tiempo total de partida', cls: '' };
  const left = st.endsAt - now;
  let lab = 'Tiempo total';
  if (st.status === 'prep') lab = `Preparación · ${mmss(st.prepEndsAt - now)}`;
  else if (st.status === 'play') lab = `Juego · fin en ${mmss(st.playEndsAt - now)}`;
  else if (st.status === 'ended') lab = left > 0 ? 'Cierre y clasificación' : 'Sesión terminada';
  const cls = left <= 150e3 ? 'crit' : left <= 300e3 ? 'warn' : '';
  return { t: mmss(left), lab, cls };
}
function clockHTML(st) { const c = clockInfo(st); return `<div class="clock ${c.cls}" id="gclock"><span>${c.t}</span><small>${esc(c.lab)}</small></div>`; }
function tickTimers() {
  const st = S.state;
  const g = $('#gclock');
  if (g && st) { const c = clockInfo(st); g.className = 'clock ' + c.cls; g.innerHTML = `<span>${c.t}</span><small>${esc(c.lab)}</small>`; }
  const now = serverNow();
  document.querySelectorAll('[data-until]').forEach((el) => {
    const until = +el.dataset.until; const total = +el.dataset.total || 1;
    const left = Math.max(0, until - now);
    if (el.dataset.bar != null) el.style.transform = `scaleX(${left / total})`;
    else el.textContent = Math.ceil(left / 1000) + ' s';
  });
}
setInterval(tickTimers, 200);

/* ---------------- sala de espera ---------------- */
function slotsHTML(st, canKick) {
  return `<div class="slots">${st.teams.map((t, i) => t
    ? `<div class="slot on c-${t.color}" data-team="${i}"><span class="n">${esc(t.name)}</span><span class="m">Equipo ${i + 1} · ${CN[t.color]}</span>
       <span class="m"><span class="dot ${t.connected ? 'on' : ''}"></span>${t.connected ? 'Conectado' : 'Desconectado'}</span>
       <span class="m">👥 ${t.members.length}: ${t.members.map((m) => esc(m.name)).join(', ')}</span>
       ${canKick ? `<button class="x" data-kick="${i}" title="Quitar equipo">✕ quitar</button>` : ''}</div>`
    : `<div class="slot c-${COLORS[i]}"><span class="n" style="color:var(--c)">Equipo ${i + 1}</span><span class="muted">Esperando equipo ${CN[COLORS[i]].toLowerCase()}…</span></div>`).join('')}</div>`;
}
function hostControls(st) {
  const all = st.teams.every(Boolean);
  if (!st.isHost) return `<p class="muted center" style="margin-top:1rem">⏳ Esperando a que el anfitrión inicie la partida…</p>`;
  return `<div class="row c" style="margin-top:1.2rem"><button class="btn big c-verde" id="b-start" ${all ? '' : 'disabled'}>▶ INICIAR PARTIDA</button></div>
    <p class="muted center">${all ? '¡Están los cuatro equipos! El cronómetro de 10:00 empezará al pulsar.' : `Faltan ${st.teams.filter((t) => !t).length} equipo(s) por conectarse.`}</p>`;
}
function bindLobby(st) {
  const b = $('#b-start');
  if (b) b.onclick = async () => { try { await api('/api/start', { code: st.code, hostToken: hostToken(st.code) }); } catch (e) { toast(e.message, true); } };
  document.querySelectorAll('[data-kick]').forEach((x) => {
    x.onclick = async () => { if (!confirm('¿Quitar este equipo de la sala?')) return; try { await api('/api/kick', { code: st.code, hostToken: hostToken(st.code), teamId: +x.dataset.kick }); } catch (e) { toast(e.message, true); } };
  });
  const leave = $('#b-leave');
  if (leave) leave.onclick = () => goHome();
}
function renderPresLobby(st) {
  const url = `${location.origin}`;
  setView('plobby', `<div class="screen" style="max-width:1200px">
    <div class="topnav">${logoSVG('sm')}<button class="btn small ghost" id="b-leave">Salir</button></div>
    <div class="panel center">
      <p class="muted" style="font-size:1.2rem">Entrad en <b style="color:var(--txt)">${esc(url)}</b> → «UNIRSE A UNA PARTIDA» → código:</p>
      <div class="code-big">${st.code}</div>
      ${slotsHTML(st, st.isHost)}
      ${hostControls(st)}
    </div></div>`);
  bindLobby(st);
}
function renderTeamLobby(st) {
  const me = st.teams[st.me];
  setView('tlobby', `<div class="screen">
    <div class="topnav">${logoSVG('sm')}<div class="row"><span class="pill dark">Sala <b style="color:var(--amarillo);letter-spacing:3px">${st.code}</b></span><button class="btn small ghost" id="b-leave">Salir</button></div></div>
    <div class="panel center c-${me.color}" style="border-color:var(--c)">
      <p class="muted">VUESTRO EQUIPO</p><h1 style="font-size:2.6rem;color:var(--c)">${esc(me.name)}</h1>
      <p>👥 ${me.members.map((m) => esc(m.name)).join(' · ')}</p>
      ${slotsHTML(st, st.isHost)}
      ${hostControls(st)}
      <p class="muted" style="margin-top:1rem">📽️ ¿Proyector? Abrid <a href="/?sala=${st.code}&vista=presentador" target="_blank" rel="noopener" style="color:var(--amarillo)">la pantalla de presentador</a> en el ordenador conectado al proyector.</p>
    </div></div>`);
  bindLobby(st);
}

/* ---------------- juego: vista de equipo ---------------- */
function stripHTML(st) {
  return st.teams.map((t) => {
    const active = st.status === 'play' && st.turn === t.id;
    const tag = t.count === 1 ? '<span class="tag last">¡ÚLTIMA CARTA!</span>' : active ? '<span class="tag">TURNO</span>' : t.unoDeclared ? '<span class="tag">UNO</span>' : '';
    return `<div class="tchip c-${t.color} ${active ? 'active' : ''}" data-team="${t.id}">${tag}
      <span class="n">${t.id === st.me ? '⭐ ' : ''}${esc(t.name)}</span><span class="p">${t.points}</span>
      <span class="k"><span class="dot ${t.connected ? 'on' : ''}"></span>${t.count} cartas · ✅${t.correct} ❌${t.wrong}</span><span class="k">👥 ${t.participation}%</span></div>`;
  }).join('');
}
function centerHTML(st, mine) {
  const t = st.teams[st.turn];
  const top = st.top;
  const newTop = top && top.id !== S.lastTop;
  let banner;
  if (st.status === 'prep') banner = `<div class="turn-banner" style="--c:#333;--cd:#111">⏳ PREPARACIÓN</div>`;
  else if (st.phase === 'question' && st.question) {
    const qt = st.teams[st.question.teamId];
    banner = `<div class="turn-banner c-${qt.color}">🎤 Responde ${esc(qt.name)}</div>`;
  } else if (st.phase === 'reveal') banner = `<div class="turn-banner c-${t.color}">Resultado…</div>`;
  else banner = `<div class="turn-banner c-${t.color} ${mine ? 'mine' : ''}">${mine ? '¡OS TOCA!' : 'Turno de ' + esc(t.name)}</div>`;
  const until = st.phase === 'play' ? st.turnEndsAt : st.phase === 'question' && st.question ? st.question.endsAt : st.status === 'prep' ? st.prepEndsAt : 0;
  const total = st.phase === 'question' ? st.cfg.answer : st.status === 'prep' ? st.cfg.prep : st.cfg.turn;
  const timer = until ? `<div class="tbar"><i data-bar data-until="${until}" data-total="${total}"></i></div><span class="tsec" data-until="${until}"></span>` : '';
  return `<div class="turn-box">${banner}${timer}</div>
    <div class="row c" style="gap:2rem">
      <div class="pile"><button class="deck-btn ${st.canDraw ? 'can' : ''}" id="b-deck" ${st.canDraw ? '' : 'disabled'} title="Robar">${backHTML('md')}</button><span class="lbl">Mazo · ${st.deckCount}</span></div>
      <div class="pile c-${st.currentColor}"><div style="position:relative"><span class="color-ring"></span>${cardHTML(top, 'lg ' + (newTop ? 'drop-in' : ''), st.currentColor)}</div><span class="lbl">Color: <b style="color:var(--c)">${CN[st.currentColor] || ''}</b></span></div>
      <div class="pile"><span class="dir ${st.direction === 1 ? '' : 'ccw'}">${st.direction === 1 ? '↻' : '↺'}</span><span class="lbl">Sentido</span></div>
    </div>`;
}
function membersHTML(st, t) {
  return `<div class="mini-panel c-${t.color}"><h3>🎤 Participación · ${t.participation}%</h3><div class="pbar"><i style="width:${t.participation}%"></i></div>
    ${t.members.map((m) => `<div class="mem"><span>${esc(m.name)}</span><span class="dn">${m.answered ? `${m.answered} resp. · ✅${m.correct}` : 'aún no ha respondido'}</span></div>`).join('')}</div>`;
}
function logHTML(st) {
  return `<div class="mini-panel"><h3>📰 Jugadas</h3><ul class="log">${st.events.slice(-7).reverse().map((e) => `<li class="${e.teamId != null && st.teams[e.teamId] ? 'c-' + st.teams[e.teamId].color : ''}">${esc(e.text)}</li>`).join('')}</ul></div>`;
}
function renderTeamGame(st) {
  const me = st.teams[st.me];
  if (app.dataset.view !== 'tgame') {
    setView('tgame', `<div class="game c-${me.color}">
      <div class="hud" id="hud"></div><div class="teams-strip" id="strip"></div>
      <div class="table"><div class="side" id="sideL"></div><div class="table-center" id="center" style="flex-direction:column"></div><div class="side" id="sideR"></div></div>
      <div class="hand-zone" id="handzone"></div></div>`);
    $('#handzone').addEventListener('click', onHandClick);
    $('#center').addEventListener('click', (e) => { if (e.target.closest('#b-deck')) act('draw'); });
  }
  const mine = st.status === 'play' && st.phase === 'play' && st.turn === st.me;
  $('#hud').innerHTML = `<div class="me-badge c-${me.color}"><span style="font-size:1.6rem">🃏</span><div><div class="n">${esc(me.name)}</div><small>Equipo ${me.id + 1} · ${CN[me.color]}</small></div></div>
    <div class="stats"><div class="stat" data-team="${me.id}"><b>${me.points}</b><small>Puntos</small></div><div class="stat"><b>${me.count}</b><small>Cartas</small></div>
    <div class="stat"><b>${me.correct}/${me.correct + me.wrong}</b><small>Aciertos</small></div><div class="stat"><b>${me.participation}%</b><small>Participación</small></div></div>
    ${clockHTML(st)}`;
  $('#strip').innerHTML = stripHTML(st);
  $('#center').innerHTML = centerHTML(st, mine);
  S.lastTop = st.top && st.top.id;
  $('#sideL').innerHTML = membersHTML(st, me);
  $('#sideR').innerHTML = logHTML(st);
  // mano
  const oldHand = $('#handzone .hand'); const handScroll = oldHand ? oldHand.scrollLeft : 0;
  const prevIds = S.handIds;
  S.handIds = new Set(st.hand.map((c) => c.id));
  const playable = new Set(st.playable);
  const hint = st.status === 'prep' ? 'Revisad vuestras cartas: el juego empieza enseguida.'
    : mine ? (st.playable.length ? 'Pulsad una carta iluminada para jugarla.' : 'Ninguna carta coincide: ¡robad del mazo!')
      : st.phase === 'question' && st.question?.teamId === st.me ? '¡Os toca responder!' : 'Esperad vuestro turno.';
  $('#handzone').innerHTML = `<div class="hand-head"><h3>Vuestras cartas (${st.hand.length}) <span class="hint">· ${hint}</span></h3>
    <div class="actions">
      <button class="btn small c-azul" data-a="draw" ${st.canDraw ? '' : 'disabled'}>🂠 ROBAR</button>
      <button class="btn small c-verde" data-a="pass" ${st.canPass ? '' : 'disabled'}>⏭ PASAR TURNO</button>
      <button class="btn small btn-uno ${st.canUno ? 'lit' : ''}" data-a="uno" ${st.canUno ? '' : 'disabled'}>¡UNO!</button>
    </div></div>
    <div class="hand">${st.hand.map((c) => {
      const cls = [mine ? (playable.has(c.id) ? 'ok' : 'no') : '', prevIds && !prevIds.has(c.id) ? 'new' : ''].join(' ');
      return cardHTML(c, cls);
    }).join('')}</div>`;
  $('#handzone .hand').scrollLeft = handScroll;
  const turnKey = `${st.turn}-${st.turnEndsAt}`;
  if (mine && S.lastTurnKey !== turnKey) { beep(700, 0.1, 2); }
  S.lastTurnKey = turnKey;
}
function onHandClick(e) {
  const btn = e.target.closest('[data-a]');
  if (btn) return act(btn.dataset.a);
  const el = e.target.closest('.card');
  if (!el) return;
  const st = S.state;
  const card = st.hand.find((c) => c.id === el.dataset.id);
  if (!card) return;
  if (!(st.status === 'play' && st.phase === 'play' && st.turn === st.me)) { toast('⛔ No es vuestro turno', true); return; }
  if (!st.playable.includes(card.id)) {
    el.classList.add('shake'); setTimeout(() => el.classList.remove('shake'), 400);
    toast(card.kind === 'wild4' ? 'El +4 solo vale si no tenéis cartas del color actual' : 'Esa carta no coincide en color ni en símbolo', true);
    return;
  }
  if (!card.color) return openWildPicker(card);
  act('play', { cardId: card.id });
}
function openWildPicker(card) {
  const st = S.state;
  const isDes = card.kind === 'desafio';
  let color = null; let target = null;
  const rivals = st.teams.filter((t) => t.id !== st.me);
  const m = localModal(`<button class="btn small ghost close" data-close>✕</button>
    <h2>${isDes ? '⚔️ Desafío' : card.kind === 'wild4' ? '+4 · Comodín' : '✦ Comodín'}</h2>
    <p class="muted">Elegid el nuevo color${isDes ? ' y el equipo al que desafiáis (responderá una pregunta difícil: si falla, ganáis +3)' : ''}.</p>
    <div class="wildpick">${COLORS.map((c) => `<button class="c-${c}" data-c="${c}">${CN[c]}</button>`).join('')}</div>
    ${isDes ? `<h3>Equipo desafiado</h3><div class="color-pick" style="grid-template-columns:repeat(3,1fr);margin:.6rem 0 1rem">${rivals.map((t) => `<button class="c-${t.color}" data-t="${t.id}">${esc(t.name)}</button>`).join('')}</div>` : ''}
    <div class="row c"><button class="btn big c-verde" id="b-wild-ok" disabled>JUGAR CARTA</button></div>`);
  const check = () => { $('#b-wild-ok').disabled = !color || (isDes && target == null); };
  m.querySelectorAll('[data-c]').forEach((b) => b.onclick = () => { color = b.dataset.c; m.querySelectorAll('[data-c]').forEach((x) => x.classList.toggle('sel', x === b)); check(); });
  m.querySelectorAll('[data-t]').forEach((b) => b.onclick = () => { target = +b.dataset.t; m.querySelectorAll('[data-t]').forEach((x) => x.classList.toggle('sel', x === b)); check(); });
  $('#b-wild-ok').onclick = () => { closeLocal(); act('play', { cardId: card.id, color, target }); };
}

/* ---------------- maquetas de web ficticia (Detective) ---------------- */
function mockHTML(kind) {
  const lines = (n) => Array.from({ length: n }, (_, i) => `<div class="ln ${i % 3 === 2 ? 's' : ''}"></div>`).join('');
  const article = (inner = '') => `<div class="ln t"></div>${lines(2)}${inner}${lines(3)}`;
  const side = (inner = '') => `<div>${inner || '<div class="ph"></div>' + lines(3)}</div>`;
  let body = '';
  let over = '';
  let top = '';
  switch (kind) {
    case 'billboard': top = '<div class="ad bill">ANUNCIO · 970×250</div>'; body = `<div class="cols"><div>${article()}</div>${side()}</div>`; break;
    case 'robapaginas': body = `<div class="cols"><div>${article('<div class="ph"></div>')}</div>${side('<div class="ad rob">ANUNCIO<br>300×600</div>')}</div>`; break;
    case 'sticky': body = `<div class="cols"><div>${article('<div class="ph"></div>')}</div>${side()}</div>`; over = '<div class="ad sticky">ANUNCIO FIJO ↓ sigue visible al hacer scroll</div>'; break;
    case 'skin': body = `<div class="cols"><div>${article('<div class="ph"></div>')}</div>${side()}</div>`; over = '<div class="ad skinL">AD</div><div class="ad skinR">AD</div>'; break;
    case 'careta': body = `<div class="cols"><div>${article('<div class="ph"></div>')}</div>${side()}</div>`; over = '<div class="ad careta">ANUNCIO<br>(empieza grande y se contrae)</div>'; break;
    case 'preroll': body = `<div class="cols full"><div><div class="ln t"></div><div class="player"><div class="ad">ANUNCIO 0:05</div><span class="skip">Tu vídeo empezará después del anuncio</span></div>${lines(3)}</div></div>`; break;
    case 'inread': body = `<div class="cols"><div><div class="ln t"></div>${lines(3)}<div class="player"><div class="ad">▶ VÍDEO PUBLICITARIO dentro del texto</div></div>${lines(3)}</div>${side()}</div>`; break;
    case 'native': body = `<div class="cols"><div>${article()}<div class="nat"><span class="tagsp">Contenido patrocinado</span><div class="ln t"></div>${lines(1)}</div></div>${side()}</div>`; break;
    case 'recomendacion': body = `<div class="cols full"><div>${article()}<b style="font:700 9px sans-serif">Te puede interesar · Promocionado</b><div class="recos"><div>Enlace promocionado</div><div>Enlace promocionado</div><div>Enlace promocionado</div></div></div></div>`; break;
    case 'cookies': body = `<div class="cols"><div>${article('<div class="ph"></div>')}</div>${side()}</div>`; over = '<div class="cookie">🍪 Usamos cookies para mejorar tu experiencia. ¿Aceptas?<br><b>Aceptar</b> <b style="background:#888">Configurar</b></div>'; break;
    default: body = `<div class="cols"><div>${article()}</div>${side()}</div>`;
  }
  return `<div class="mock"><div class="bar"><i></i><i></i><i></i><span>www.diario-ficticio.es</span></div><div class="mast">DIARIO FICTICIO</div>${top}${body}${over}</div>`;
}

/* ---------------- modales del servidor: preparación, pregunta, resultado ---------------- */
function syncModal(st) {
  const root = $('#modal-root');
  const pres = st.role === 'presentador';
  let key = null;
  if (st.status === 'prep') key = `prep-${st.teams.map((t) => (t.ready ? 1 : 0)).join('')}`;
  else if (st.status === 'play' && st.question) key = 'q-' + st.question.id + '-' + st.question.endsAt;
  else if (st.status === 'play' && st.reveal) key = 'r-' + st.reveal.endsAt;
  if (key === S.modalKey) return;
  S.modalKey = key;
  if (!key) { root.innerHTML = ''; return; }
  if (key.startsWith('prep')) root.innerHTML = prepModal(st, pres);
  else if (key.startsWith('q-')) root.innerHTML = questionModal(st, pres);
  else root.innerHTML = revealModal(st, pres);
  bindModal(st);
  tickTimers();
}
function prepModal(st, pres) {
  const ready = st.teams.map((t) => `<span class="pill c-${t.color}">${t.ready ? '✅' : '⏳'} ${esc(t.name)}</span>`).join(' ');
  const me = pres ? null : st.teams[st.me];
  return `<div class="modal-bg ${pres ? 'pres-q' : ''}"><div class="modal center" style="--c:var(--amarillo)">
    <h2>🃏 ¡Cartas repartidas!</h2>
    <p class="qtext" style="margin:.3rem 0">Preparación: <span class="tsec" data-until="${st.prepEndsAt}"></span></p>
    <div class="tbar" style="margin:0 auto 1rem"><i data-bar data-until="${st.prepEndsAt}" data-total="${st.cfg.prep}"></i></div>
    <ul class="rules" style="text-align:left;max-width:640px;margin:0 auto">
      <li>Jugad cartas del <b>mismo color</b> o <b>mismo número/símbolo</b>. Las cartas de número y las especiales abren una <b>pregunta</b>.</li>
      <li>Cada color es una categoría: 🟥 Formatos · 🟦 Segmentación · 🟩 Ubicación y UX · 🟨 Estrategia. El número marca la dificultad.</li>
      <li>Respuesta correcta <b>+2</b> · reto especial <b>+3</b>. Cada pregunta la contesta un <b>portavoz distinto</b>.</li>
      <li>Turnos de 15 s para jugar y 15 s para responder. ¡Cantad <b>¡UNO!</b> con 2 cartas!</li>
    </ul>
    <p style="margin-top:1rem">${ready}</p>
    <div class="row c">
      ${me ? `<button class="btn big c-verde" id="b-ready" ${me.ready ? 'disabled' : ''}>${me.ready ? '✅ ¡LISTOS! Esperando al resto…' : '👍 ¡ESTAMOS LISTOS!'}</button>
        <button class="btn ghost" data-close-prep>Ver mis cartas</button>` : ''}
      ${st.isHost ? '<button class="btn c-rojo" id="b-skip">⏩ Empezar ya</button>' : ''}
    </div></div></div>`;
}
function qHeadHTML(q) {
  const sp = q.special ? SPECIAL[q.special] : null;
  return `<div class="qhead">
    ${q.cat ? `<span class="pill c-${q.cat}">${CAT_ICON[q.cat]} ${CAT[q.cat]}</span>` : ''}
    ${sp ? `<span class="pill dark">${sp.i} ${sp.n.toUpperCase()} · ${q.challenger != null ? 'desafío' : '+3'}</span>` : `<span class="pill dark">+2 puntos</span>`}
    <span class="pill dark">${LEVEL[q.level]}</span><span class="pill dark">${esc(q.kind)}</span>
    ${q.ficticio ? '<span class="pill fic">🧪 Caso ficticio</span>' : ''}</div>`;
}
function questionModal(st, pres) {
  const q = st.question;
  const t = st.teams[q.teamId];
  const mine = !pres && q.teamId === st.me;
  const ch = q.challenger != null ? st.teams[q.challenger] : null;
  const opts = q.type === 'texto'
    ? (mine ? `<div class="row"><input class="input" id="q-text" maxlength="60" placeholder="Escribid la respuesta…" autocomplete="off" style="flex:1"><button class="btn c-verde" id="q-send">RESPONDER</button></div>`
      : `<p class="muted">✍️ Pregunta de respuesta escrita: ${esc(t.name)} está escribiendo…</p>`)
    : `<div class="opts">${q.options.map((o, i) => `<button class="opt" data-i="${i}" ${mine ? '' : 'disabled'}><span class="l">${'ABCD'[i]}</span><span>${esc(o)}</span></button>`).join('')}</div>
       ${mine ? '<div class="row c" style="margin-top:.9rem"><button class="btn big c-verde" id="q-confirm" disabled>CONFIRMAR RESPUESTA</button></div>' : ''}`;
  const who = mine ? `Debatid en equipo · <b>${esc(q.speakerName)}</b> comunica y marca la respuesta`
    : `${esc(t.name)} debate · portavoz: <b>${esc(q.speakerName)}</b>`;
  return `<div class="modal-bg ${pres ? 'pres-q' : ''}"><div class="modal c-${t.color}">
    ${qHeadHTML(q)}
    ${ch ? `<p class="pill c-${ch.color}" style="margin-bottom:.6rem">⚔️ ${esc(ch.name)} desafía a ${esc(t.name)}</p>` : ''}
    <div class="speaker c-${t.color}"><span class="mic">🎤</span><div><small>${esc(t.name)} · responde</small><div class="who">${esc(q.speakerName)}</div><small>${who}</small></div></div>
    ${q.visual ? mockHTML(q.visual) : ''}
    <div class="qtext">${esc(q.prompt)}</div>
    ${opts}
    <div class="qtimer"><span>⏱️</span><div class="tbar"><i data-bar data-until="${q.endsAt}" data-total="${st.cfg.answer}"></i></div><span class="tsec" data-until="${q.endsAt}"></span></div>
  </div></div>`;
}
function revealModal(st, pres) {
  const r = st.reveal;
  const t = st.teams[r.teamId];
  const involved = !pres && (r.teamId === st.me || st.turn === st.me);
  return `<div class="modal-bg ${pres ? 'pres-q' : ''}"><div class="modal c-${t.color}">
    <div class="result ${r.ok ? 'ok' : 'ko'}"><div class="big">${r.ok ? '✅ ¡CORRECTO!' : r.timeout ? '⏰ ¡TIEMPO!' : '❌ ¡FALLO!'}</div>
      <p style="font-size:1.2rem;font-weight:900">${esc(t.name)} · portavoz ${esc(r.speakerName)} · <span style="color:var(--amarillo)">${esc(r.pointsText)}</span></p></div>
    <p class="muted" style="margin:.2rem 0">${esc(r.prompt)}</p>
    ${!r.ok ? `<div class="answer-box given">Vuestra respuesta: <b>${esc(r.given)}</b></div>` : ''}
    <div class="answer-box">✔️ Respuesta correcta: <b>${esc(r.correct)}</b></div>
    <div class="exp">💡 ${esc(r.exp)}</div>
    <div class="qtimer"><div class="tbar"><i data-bar data-until="${r.endsAt}" data-total="${st.cfg.reveal}"></i></div>
    ${involved ? '<button class="btn small c-verde" id="b-continue">CONTINUAR ▶</button>' : ''}</div>
  </div></div>`;
}
function bindModal(st) {
  const root = $('#modal-root');
  const ready = $('#b-ready');
  if (ready) ready.onclick = () => act('ready');
  const skip = $('#b-skip');
  if (skip) skip.onclick = async () => { try { await api('/api/skip-prep', { code: st.code, hostToken: hostToken(st.code) }); } catch (e) { toast(e.message, true); } };
  const hide = root.querySelector('[data-close-prep]');
  if (hide) hide.onclick = () => { root.innerHTML = ''; };
  const cont = $('#b-continue');
  if (cont) cont.onclick = () => act('continue');
  let sel = null;
  root.querySelectorAll('.opt:not([disabled])').forEach((b) => {
    b.onclick = () => {
      sel = +b.dataset.i;
      root.querySelectorAll('.opt').forEach((x) => { x.style.borderColor = x === b ? '#fff' : ''; x.style.background = x === b ? '#2a2a44' : ''; });
      $('#q-confirm').disabled = false;
    };
  });
  const conf = $('#q-confirm');
  if (conf) conf.onclick = () => { conf.disabled = true; act('answer', { answer: sel }); };
  const send = $('#q-send');
  if (send) {
    const inp = $('#q-text');
    inp.focus();
    const go = () => { if (!inp.value.trim()) return toast('Escribid una respuesta', true); send.disabled = true; act('answer', { answer: inp.value }); };
    send.onclick = go;
    inp.onkeydown = (e) => { if (e.key === 'Enter') go(); };
  }
}

/* ---------------- presentador ---------------- */
function rankOrder(st) {
  return st.teams.slice().sort((a, b) => b.points - a.points || b.correct - a.correct || b.participation - a.participation);
}
function pteamHTML(st, t) {
  const active = st.status === 'play' && st.turn === t.id;
  const tag = t.count === 1 ? '<span class="tag last">¡ÚLTIMA CARTA!</span>' : active ? '<span class="tag">▶ TURNO</span>' : '';
  return `<div class="pteam c-${t.color} ${active ? 'active' : ''}" data-team="${t.id}">${tag}
    <div class="top"><span class="n">${esc(t.name)}</span><span class="pts">${t.points}</span></div>
    <div class="backs">${backsHTML(t.count, 14)}</div>
    <div class="grid3"><div><b>${t.count}</b><small>Cartas</small></div><div><b>${t.correct}</b><small>Aciertos</small></div><div><b>${t.wrong}</b><small>Fallos</small></div></div>
    <div><small class="muted">Participación ${t.participation}%</small><div class="pbar"><i style="width:${t.participation}%"></i></div></div>
    <div class="muted" style="font-size:.85rem"><span class="dot ${t.connected ? 'on' : ''}"></span>${t.members.map((m) => `${esc(m.name)}${m.answered ? ` (${m.answered})` : ''}`).join(' · ')}</div></div>`;
}
function renderPresenter(st) {
  if (app.dataset.view !== 'pgame') {
    setView('pgame', `<div class="pres"><div class="pres-head" id="phead"></div><div class="pres-main" id="pmain"></div><div class="pres-foot" id="pfoot"></div></div>`);
  }
  $('#phead').innerHTML = `${logoSVG('sm')}<div class="pres-code">Sala <b>${st.code}</b><br><span style="font-size:1rem">${st.status === 'prep' ? 'Preparación y reparto de cartas' : 'Juego en curso'}</span></div>${clockHTML(st)}`;
  const t = st.teams[st.turn];
  const newTop = st.top && st.top.id !== S.lastTop;
  const until = st.phase === 'play' ? st.turnEndsAt : st.phase === 'question' && st.question ? st.question.endsAt : 0;
  const banner = st.status === 'prep' ? '⏳ PREPARACIÓN' : st.phase === 'question' && st.question ? `🎤 Responde ${esc(st.teams[st.question.teamId].name)}` : `Turno de ${esc(t.name)}`;
  const bc = st.phase === 'question' && st.question ? st.teams[st.question.teamId].color : t.color;
  $('#pmain').innerHTML = `<div class="pcol">${pteamHTML(st, st.teams[0])}${pteamHTML(st, st.teams[1])}</div>
    <div class="pcenter"><div class="turn-banner c-${bc}">${banner}</div>
      ${until ? `<div class="tbar"><i data-bar data-until="${until}" data-total="${st.phase === 'question' ? st.cfg.answer : st.cfg.turn}"></i></div>` : ''}
      <div class="row c" style="gap:2.2rem">
        <div class="pile">${backHTML('lg')}<span class="lbl">Mazo · ${st.deckCount}</span></div>
        <div class="pile c-${st.currentColor}"><div style="position:relative"><span class="color-ring"></span>${cardHTML(st.top, 'xl ' + (newTop ? 'drop-in' : ''), st.currentColor)}</div><span class="lbl">Color: <b style="color:var(--c)">${CN[st.currentColor] || ''}</b></span></div>
        <div class="pile"><span class="dir ${st.direction === 1 ? '' : 'ccw'}" style="font-size:3.4rem">${st.direction === 1 ? '↻' : '↺'}</span><span class="lbl">Sentido</span></div>
      </div>
      <div style="width:100%"><h3 style="margin-bottom:.4rem">🏆 Clasificación provisional</h3>
      <ol class="rank">${rankOrder(st).map((x, i) => `<li class="c-${x.color}"><span class="pos">${i + 1}</span><span>${esc(x.name)}</span><span>${x.points} pts · ${x.participation}%</span></li>`).join('')}</ol></div>
    </div>
    <div class="pcol">${pteamHTML(st, st.teams[2])}${pteamHTML(st, st.teams[3])}</div>`;
  S.lastTop = st.top && st.top.id;
  $('#pfoot').innerHTML = `<div class="mini-panel" style="flex:1"><ul class="log">${st.events.slice(-3).reverse().map((e) => `<li class="${e.teamId != null && st.teams[e.teamId] ? 'c-' + st.teams[e.teamId].color : ''}">${esc(e.text)}</li>`).join('')}</ul></div>
    ${st.isHost && st.status === 'prep' ? '<button class="btn c-rojo" id="b-skip2">⏩ Empezar ya</button>' : ''}`;
  const sk = $('#b-skip2');
  if (sk) sk.onclick = async () => { try { await api('/api/skip-prep', { code: st.code, hostToken: hostToken(st.code) }); } catch (e) { toast(e.message, true); } };
}

/* ---------------- final ---------------- */
function renderFinal(st) {
  const f = st.final;
  const ranked = f.ranking.map((id) => st.teams[id]);
  const w = ranked[0];
  const reason = f.reason === 'sin-cartas' ? `¡Se ha quedado sin cartas!` : `¡Fin del tiempo! Gana con ${w.points} puntos`;
  if (!S.finalShown) { S.finalShown = true; confetti(); fx('¡VICTORIA!', w.color, w.name); }
  setView('final', `<div class="final">
    <div class="topnav">${logoSVG('sm')}${clockHTML(st)}</div>
    <div class="winner c-${w.color}"><span class="crown">👑</span><p>EQUIPO GANADOR</p><h1>${esc(w.name)}</h1><p>${reason}</p>
      <p>⏱️ Tiempo total de partida: ${mmss(f.playedMs)}</p></div>
    <div class="panel" style="margin-top:1rem"><h2 style="margin-bottom:.5rem">🏆 Clasificación final</h2>
      <div style="overflow-x:auto"><table class="rt"><thead><tr><th>#</th><th style="text-align:left">Equipo</th><th>Puntos</th><th>Aciertos</th><th>Fallos</th><th>Participación</th><th>Cartas</th></tr></thead>
      <tbody>${ranked.map((t, i) => `<tr class="c-${t.color}"><td>${['🥇', '🥈', '🥉', '4'][i]}</td><td class="tn" style="color:var(--c)">${esc(t.name)}</td><td>${t.points}</td><td>${t.correct}</td><td>${t.wrong}</td><td>${t.participation}%</td><td>${t.count}</td></tr>`).join('')}</tbody></table></div>
    </div>
    <div class="panel"><h2 style="margin-bottom:.7rem">🎤 Participación individual</h2><div class="ind">
      ${ranked.map((t) => `<div class="box c-${t.color}"><h3>${esc(t.name)} · ${t.participation}%</h3>${t.members.map((m) => `<div class="mem"><span>${esc(m.name)}</span><span class="dn">${m.answered} resp. · ✅${m.correct} ❌${m.wrong}</span></div>`).join('')}</div>`).join('')}
    </div></div>
    <div class="row c" style="margin-top:1.4rem"><button class="btn big c-verde" id="b-again">🔁 VOLVER A JUGAR</button><button class="btn big c-azul" id="b-home">🏠 VOLVER AL INICIO</button></div>
    <p class="muted center">«Volver a jugar» devuelve a los cuatro equipos a la sala con los mismos nombres e integrantes.</p>
  </div>`);
  $('#b-home').onclick = () => goHome();
  $('#b-again').onclick = async () => {
    const s = S.session;
    try { await api('/api/rematch', { code: s.code, token: s.token, hostToken: hostToken(s.code) }); }
    catch (e) { toast(e.message, true); }
  };
}

/* ---------------- arranque ---------------- */
(function boot() {
  const p = new URLSearchParams(location.search);
  const sala = (p.get('sala') || '').toUpperCase();
  if (sala && p.get('vista') === 'presentador') { startPresenter(sala); return; }
  if (S.session && (!sala || S.session.code === sala)) { connect(); return; }
  if (sala) { saveSession(null); renderJoin(sala); return; }
  renderHome();
})();
