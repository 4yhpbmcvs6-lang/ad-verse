'use strict';
/*
 * Prueba automática de AD-VERSE: arranca el servidor con tiempos acortados,
 * conecta 4 equipos + 1 presentador por HTTP/SSE (como 5 ordenadores) y juega partidas completas.
 * Uso:  node test/run-tests.js
 */
process.env.PORT = process.env.PORT || '3999';
process.env.ADVERSE_TOTAL_SEC = '36';
process.env.ADVERSE_PREP_SEC = '2';
process.env.ADVERSE_CLOSING_SEC = '7.2';
process.env.ADVERSE_TURN_SEC = '1.2';
process.env.ADVERSE_ANSWER_SEC = '1.2';
process.env.ADVERSE_REVEAL_SEC = '0.3';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { server, rooms } = require('../server.js');
const { QUESTIONS, SPECIALS } = require('../game/questions.js');
const BASE = `http://127.0.0.1:${process.env.PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const results = [];
function check(n, name, cond, info = '') {
  if (cond) pass++; else fail++;
  results.push(`${cond ? '✅' : '❌'} [${n}] ${name}${info ? ' — ' + info : ''}`);
}
function post(p, body) {
  return new Promise((resolve) => {
    const data = JSON.stringify(body || {});
    const req = http.request(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, (res) => {
      let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(d || '{}') }));
    });
    req.end(data);
  });
}
function get(p) {
  return new Promise((resolve) => http.get(BASE + p, (res) => { let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => resolve({ status: res.statusCode, body: d })); }));
}
function stream(q) {
  const c = { state: null, raw: '', all: [] };
  c.req = http.get(BASE + '/api/stream?' + new URLSearchParams(q), (res) => {
    let buf = '';
    res.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        const line = block.split('\n').find((l) => l.startsWith('data: '));
        if (line) { c.raw = line.slice(6); c.state = JSON.parse(c.raw); c.all.push(c.raw); }
      }
    });
  });
  return c;
}

(async () => {
  await new Promise((r) => server.listening ? r() : server.on('listening', r));

  /* 7 y 8: banco de preguntas y exclusión de la Propuesta 3 */
  const cats = { rojo: 0, azul: 0, verde: 0, amarillo: 0 };
  QUESTIONS.forEach((q) => cats[q.cat]++);
  const all = [...QUESTIONS, ...SPECIALS];
  const fieldsOk = all.every((q) => q.q && q.exp && q.level && q.kind && (q.type === 'texto' ? q.accept?.length && q.display : q.options?.length >= 2 && q.options[q.answer] !== undefined));
  check(7, 'Banco de preguntas', QUESTIONS.length >= 40 && Object.values(cats).every((n) => n >= 10) && fieldsOk,
    `${QUESTIONS.length} preguntas normales (${Object.entries(cats).map(([k, v]) => k + ' ' + v).join(', ')}) + ${SPECIALS.length} retos especiales; tipos: ${[...new Set(all.map((q) => q.kind))].join(', ')}; niveles 1/2/3: ${[1, 2, 3].map((l) => QUESTIONS.filter((q) => q.level === l).length).join('/')}`);
  const bankText = fs.readFileSync(path.join(__dirname, '../game/questions.js'), 'utf8').split('\n').filter((l) => !l.trim().startsWith('*') && !l.trim().startsWith('/*')).join('\n').toLowerCase();
  const banned = ['vertical', 'verticales', '7.3', 'propuesta 3', 'tercera propuesta', 'teléfonos móviles', 'consumo habitual'];
  const hits = banned.filter((w) => bankText.includes(w));
  const front = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8').toLowerCase();
  const hitsF = ['vertical', 'propuesta 3'].filter((w) => front.includes(w));
  check(8, 'Exclusión total de la Propuesta 3 (vídeos verticales para móvil)', !hits.length && !hitsF.length, hits.length || hitsF.length ? 'encontrado: ' + [...hits, ...hitsF].join(', ') : 'ningún término de 7.3 en preguntas ni interfaz');

  /* 1: crear partida */
  const cr = await post('/api/create');
  const code = cr.body.code; const host = cr.body.hostToken;
  check(1, 'Creación de partidas', cr.status === 200 && /^[A-Z0-9]{5}$/.test(code) && host, 'código ' + code);
  const presenter = stream({ code });

  /* 2: acceso de los cuatro equipos */
  const colors = ['rojo', 'azul', 'verde', 'amarillo'];
  const T = [];
  for (let i = 0; i < 4; i++) {
    const r = await post('/api/join', { code, name: 'Equipo ' + colors[i], color: colors[i], members: Array.from({ length: 2 + i }, (_, k) => `Persona${i}${k}`) });
    T.push({ token: r.body.token, id: r.body.teamId, status: r.status });
  }
  const dup = await post('/api/join', { code, name: 'Intruso', color: 'rojo', members: ['a', 'b'] });
  const bad = await post('/api/join', { code: 'ZZZZZ', name: 'X', color: 'rojo', members: ['a', 'b'] });
  const few = await post('/api/create').then((c2) => post('/api/join', { code: c2.body.code, name: 'Solo', color: 'rojo', members: ['a'] }));
  const early = await post('/api/start', { code, hostToken: 'falso' });
  check(2, 'Acceso de los cuatro equipos mediante código', T.every((t) => t.status === 200) && dup.status === 400 && bad.status === 404 && few.status === 400 && early.status === 400,
    'color ocupado, código falso, 1 integrante y anfitrión falso rechazados');
  T.forEach((t) => (t.c = stream({ code, token: t.token })));
  await sleep(300);
  const st = await post('/api/start', { code, hostToken: host });
  await sleep(400);
  const room = rooms.get(code);

  /* 4: privacidad */
  const pres = presenter.state;
  const others = room.teams.slice(1).flatMap((t) => t.hand.map((c) => c.id));
  const t0raw = T[0].c.raw;
  const leak = others.filter((id) => new RegExp(`"id":"${id}"`).test(t0raw) && id !== room.discard[room.discard.length - 1].id);
  check(4, 'Privacidad de las cartas', st.status === 200 && !('hand' in pres) && T[0].c.state.hand.length === 7 && !leak.length && !/"hand"/.test(presenter.raw),
    `presentador sin manos; el equipo rojo recibe solo sus 7 cartas; cartas ajenas filtradas: ${leak.length}`);

  /* 3: sincronización */
  await sleep(2200);
  const tops = [presenter, ...T.map((t) => t.c)].map((c) => c.state && `${c.state.status}|${c.state.turn}|${c.state.top?.id}|${c.state.endsAt}`);
  check(3, 'Sincronización entre ordenadores (5 conexiones)', new Set(tops).size === 1 && presenter.state.status === 'play', tops[0]);

  /* 5: turnos */
  const notTurn = T.find((t) => t.id !== room.turn);
  const cardX = room.teams[notTurn.id].hand[0];
  const r5 = await post('/api/action', { code, token: notTurn.token, type: 'play', cardId: cardX.id });
  const r5b = await post('/api/action', { code, token: notTurn.token, type: 'draw' });
  check(5, 'Turnos y bloqueo fuera de turno', r5.status === 400 && /turno/i.test(r5.body.error) && r5b.status === 400, r5.body.error);

  /* 6: cartas especiales (escenario controlado) */
  const cur = room.teams[room.turn];
  const tok = T[cur.id].token;
  room.currentColor = 'azul';
  room.discard.push({ id: 'tz', color: 'azul', kind: 'num', value: 5, concept: 'publico', label: 'x', icon: '' });
  cur.hand = [{ id: 'w4', color: null, kind: 'wild4' }, { id: 'az', color: 'azul', kind: 'draw2' }, { id: 'rr', color: 'rojo', kind: 'reverse' }, { id: 'v1', color: 'verde', kind: 'num', value: 1, concept: 'cabecera', label: 'x', icon: '' }];
  const w4bad = await post('/api/action', { code, token: tok, type: 'play', cardId: 'w4', color: 'rojo' });
  const nextId = (room.turn + room.direction + 4) % 4;
  const before = room.teams[nextId].hand.length;
  const d2 = await post('/api/action', { code, token: tok, type: 'play', cardId: 'az' });
  const afterTurn = room.turn;
  const victimGot = room.teams[nextId].hand.length - before;
  check(6, 'Cartas especiales: +4 restringido y +2 (roba 2 y pierde turno)', w4bad.status === 400 && /color actual/.test(w4bad.body.error) && d2.status === 200 && victimGot === 2 && afterTurn === (nextId + room.direction + 4) % 4,
    `+4 rechazado con color azul en mano; víctima robó ${victimGot}; turno salta al ${afterTurn}`);
  // reversa
  const cur2 = room.teams[room.turn];
  room.currentColor = 'rojo';
  cur2.hand.push({ id: 'rv', color: 'rojo', kind: 'reverse' }, { id: 'pad', color: 'verde', kind: 'skip' }, { id: 'pad2', color: 'verde', kind: 'skip' });
  const dir0 = room.direction;
  await post('/api/action', { code, token: T[cur2.id].token, type: 'play', cardId: 'rv' });
  const revOk = room.direction === -dir0 && room.turn === (cur2.id - dir0 + 4) % 4;
  // comodín + desafío
  const cur3 = room.teams[room.turn];
  cur3.hand.push({ id: 'ds', color: null, kind: 'desafio' }, { id: 'pad3', color: 'verde', kind: 'skip' });
  const target = (cur3.id + 2) % 4;
  await post('/api/action', { code, token: T[cur3.id].token, type: 'play', cardId: 'ds', color: 'verde', target });
  const desOk = room.phase === 'question' && room.question.teamId === target && room.question.challenger === cur3.id && room.currentColor === 'verde';
  const tPts = room.teams[cur3.id].points;
  await post('/api/action', { code, token: T[target].token, type: 'answer', answer: room.question.order.indexOf((room.question.q.answer + 1) % room.question.q.options.length) });
  const desWin = room.teams[cur3.id].points - tPts === 3;
  check(6, 'Cartas especiales: reversa, comodín y desafío (+3 al retador si el rival falla)', revOk && desOk && desWin, `sentido ${dir0}→${room.direction}`);

  /* 10: puntuaciones (respuesta correcta +2, especial +3, incorrecta 0) */
  await sleep(500);
  const cur4 = room.teams[room.turn];
  room.currentColor = 'rojo';
  cur4.hand.push({ id: 'n9', color: 'rojo', kind: 'num', value: 2, concept: 'banner', label: 'Banner', icon: '' }, { id: 'det', color: 'rojo', kind: 'detective' }, { id: 'pad4', color: 'verde', kind: 'skip' });
  let p0 = cur4.points;
  await post('/api/action', { code, token: T[cur4.id].token, type: 'play', cardId: 'n9' });
  await sleep(150);
  const qv = presenter.state.question;
  const noAnswerLeak = !!qv && !('answer' in qv) && !('accept' in qv) && !('exp' in qv) && !presenter.raw.includes(room.question?.q.exp || '@@');
  const Q = room.question;
  const right = Q.q.type === 'texto' ? Q.q.accept[0] : Q.order.indexOf(Q.q.answer);
  await post('/api/action', { code, token: T[cur4.id].token, type: 'answer', answer: right });
  const plus2 = cur4.points - p0 === 2;
  await post('/api/action', { code, token: T[cur4.id].token, type: 'continue' });
  // forzar que vuelva a tocarle a ese equipo
  room.turn = cur4.id; room.phase = 'play'; room.drew = false; room.turnEndsAt = Date.now() + 5000; room.currentColor = 'rojo';
  p0 = cur4.points;
  await post('/api/action', { code, token: T[cur4.id].token, type: 'play', cardId: 'det' });
  const Q2 = room.question;
  const isSpecial = Q2 && Q2.special === 'detective' && !!Q2.q.visual;
  const r2 = Q2.q.type === 'texto' ? Q2.q.accept[0] : Q2.order.indexOf(Q2.q.answer);
  await post('/api/action', { code, token: T[cur4.id].token, type: 'answer', answer: r2 });
  const plus3 = cur4.points - p0 === 3;
  await post('/api/action', { code, token: T[cur4.id].token, type: 'continue' });
  check(10, 'Puntuaciones (+2 correcta, +3 reto especial, 0 incorrecta)', plus2 && plus3 && isSpecial && desWin, `pregunta ${Q.q.id} +2, Detective ${Q2.q.id} +3`);
  check(4, 'Privacidad de las respuestas (no se envían antes de responder)', noAnswerLeak, 'la solución y la explicación solo llegan tras responder');

  // UNO: jugar la penúltima sin cantar → +2
  await sleep(300);
  const cu = room.teams[room.turn];
  room.currentColor = 'amarillo';
  cu.hand = [{ id: 'u1', color: 'amarillo', kind: 'skip' }, { id: 'u2', color: 'azul', kind: 'skip' }];
  await post('/api/action', { code, token: T[cu.id].token, type: 'play', cardId: 'u1' });
  const penal = cu.hand.length === 3;
  const cu2 = room.teams[room.turn];
  room.currentColor = 'amarillo';
  cu2.hand = [{ id: 'u3', color: 'amarillo', kind: 'reverse' }, { id: 'u4', color: 'azul', kind: 'skip' }];
  const unoBtn = T[cu2.id].c.state; // estado antes de cantar
  await post('/api/action', { code, token: T[cu2.id].token, type: 'uno' });
  await post('/api/action', { code, token: T[cu2.id].token, type: 'play', cardId: 'u3' });
  check(6, 'Botón ¡UNO! y aviso de última carta', penal && cu2.hand.length === 1 && room.events.some((e) => e.type === 'last') && room.events.some((e) => e.type === 'penalty'), 'sin cantar → +2; cantando → «ÚLTIMA CARTA»');

  /* Partida automática con bots */
  let seenQ = [];
  let speakers = { 0: [], 1: [], 2: [], 3: [] };
  async function runBots(noWin) {
    seenQ = []; speakers = { 0: [], 1: [], 2: [], 3: [] };
    let lastQKey = '';
    const bot = setInterval(async () => {
      if (room.status !== 'play') return;
      if (noWin) for (const t of room.teams) if (t.hand.length < 3) t.hand.push({ id: 'x' + Math.random(), color: 'verde', kind: 'skip' });
      if (room.phase === 'question' && room.question) {
        const k = room.question.q.id + room.question.startedAt;
        if (k !== lastQKey) { lastQKey = k; seenQ.push(room.question.q.id); speakers[room.question.teamId].push(room.question.speaker); }
        const tq = T[room.question.teamId];
        if (Math.random() < 0.5) return;
        const q = room.question.q;
        await post('/api/action', { code, token: tq.token, type: 'answer', answer: q.type === 'texto' ? 'no lo sé' : Math.floor(Math.random() * q.options.length) });
        return;
      }
      if (room.phase !== 'play') return;
      const t = T[room.turn];
      const s = t.c.state;
      if (!s || s.turn !== t.id || s.phase !== 'play') return;
      if (Math.random() < 0.15) return;
      if (s.canUno && Math.random() < 0.7) await post('/api/action', { code, token: t.token, type: 'uno' });
      const pc = s.hand.find((c) => s.playable.includes(c.id));
      if (pc) await post('/api/action', { code, token: t.token, type: 'play', cardId: pc.id, color: 'rojo', target: (t.id + 1) % 4 });
      else if (s.canDraw) await post('/api/action', { code, token: t.token, type: 'draw' });
      else if (s.canPass) await post('/api/action', { code, token: t.token, type: 'pass' });
    }, 60);
    while (room.status === 'play' || room.status === 'prep') await sleep(200);
    clearInterval(bot);
    await sleep(400);
  }
  await runBots(false);
  const firstReason = room.final.reason;
  check(12, 'Final de la partida 1 (natural)', room.status === 'ended', firstReason === 'sin-cartas' ? 'un equipo se quedó sin cartas → gana aunque tenga menos puntos' : 'terminó por tiempo');
  const rkA = room.final.ranking.map((id) => room.teams[id]);
  const okA = firstReason !== 'sin-cartas' || rkA[0].hand.length === 0;
  check(13, 'Si un equipo se queda sin cartas, es el ganador', okA, rkA.map((t) => `${t.name}(${t.hand.length} cartas, ${t.points}p)`).join(' > '));
  // Partida 2: nadie puede ganar por cartas → debe terminar por tiempo
  await post('/api/rematch', { code, token: T[1].token });
  await post('/api/start', { code, hostToken: host });
  await runBots(true);

  /* 7: sin repeticiones */
  const uniq = new Set(seenQ).size === seenQ.length;
  check(7, 'Preguntas sin repetir durante la partida', uniq && seenQ.length >= 5, `${seenQ.length} preguntas lanzadas en la partida 2, ${new Set(seenQ).size} distintas`);

  /* 9: rotación de portavoces */
  let rotOk = true;
  for (const [id, seq] of Object.entries(speakers)) {
    const n = room.teams[id].members.length;
    for (let i = 0; i < seq.length; i += n) { const chunk = seq.slice(i, i + n); if (new Set(chunk).size !== chunk.length) rotOk = false; }
  }
  const partOk = room.teams.every((t) => t.members.reduce((a, m) => a + m.answered, 0) === t.correct + t.wrong);
  check(9, 'Rotación de portavoces y registro de participación', rotOk && partOk, Object.entries(speakers).map(([id, s]) => `${room.teams[id].name}: [${s.join(',')}]`).join(' · '));

  /* 11 y 12: cronómetro y final automático */
  const warns = [...room.warned];
  const endedAt = room.endedAt - room.startAt;
  const expected = 36000 - 7200;
  const reason = room.final.reason;
  check(11, 'Cronómetro global del servidor y avisos', warns.includes('warn5') && warns.includes('warn2') && room.events.some((e) => e.type === 'warning') && presenter.state.endsAt - presenter.state.startAt === 36000,
    `avisos: ${warns.join(', ')}; duración total ${36} s en modo prueba (10:00 en real)`);
  check(12, 'Final automático', room.status === 'ended' && (reason === 'sin-cartas' || Math.abs(endedAt - expected) < 600),
    reason === 'tiempo' ? `terminó por tiempo a los ${(endedAt / 1000).toFixed(1)} s (esperado ${expected / 1000} s)` : 'un equipo se quedó sin cartas');

  /* 13: clasificación */
  const rk = room.final.ranking.map((id) => room.teams[id]);
  let sorted = true;
  const start = reason === 'sin-cartas' ? 1 : 0;
  for (let i = start + 1; i < rk.length; i++) {
    const a = rk[i - 1], b = rk[i];
    if (a.points < b.points || (a.points === b.points && a.correct < b.correct)) sorted = false;
  }
  check(13, 'Clasificación final ordenada (puntos → aciertos → participación)', sorted && presenter.state.final && T.every((t) => t.c.state.status === 'ended'),
    rk.map((t) => `${t.name} ${t.points}p/${t.correct}✓`).join(' > '));

  await sleep(7500);
  check(11, 'Cierre: aviso final de 30 s y fin de los 10:00 (escalados)', room.warned.has('warn30') && room.warned.has('closed'), 'el reloj del servidor llega a 0:00');

  /* 14: reinicio */
  const rm = await post('/api/rematch', { code, token: T[2].token });
  await sleep(300);
  check(14, 'Reinicio de partida («Volver a jugar»)', rm.status === 200 && room.status === 'lobby' && room.teams.every((t) => t && t.points === 0 && t.hand.length === 0) && T[0].c.state.status === 'lobby' && presenter.state.status === 'lobby',
    'los 4 equipos vuelven a la sala con puntos a 0');
  const st2 = await post('/api/start', { code, hostToken: host });
  await sleep(300);
  check(14, 'Nueva partida tras el reinicio', st2.status === 200 && room.status === 'prep' && room.teams.every((t) => t.hand.length === 7));

  // estáticos
  const idx = await get('/');
  const js = await get('/app.js');
  const trav = await get('/..%2fserver.js');
  check(0, 'Servidor de archivos (index, app.js, sin acceso fuera de /public)', idx.status === 200 && js.status === 200 && trav.status !== 200 || (trav.status === 200 && !trav.body.includes('createServer')));

  console.log('\n' + results.join('\n'));
  console.log(`\n${pass} correctas · ${fail} fallidas\n`);
  presenter.req.destroy(); T.forEach((t) => t.c.req.destroy());
  server.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
