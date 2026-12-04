'use strict';
/*
 * AD-VERSE — servidor multijugador en tiempo real.
 * Node.js >= 18, SIN dependencias externas.
 *  - Toda la lógica (mazo, turnos, cronómetro, preguntas, puntos) vive aquí: el servidor manda.
 *  - Cada ordenador recibe su estado por Server-Sent Events (SSE) y envía acciones por POST.
 *  - Cada equipo solo recibe SUS cartas. La pantalla de presentador no recibe ninguna mano.
 *  - Las respuestas correctas nunca se envían al navegador antes de responder.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { QUESTIONS, SPECIALS, CONCEPTS } = require('./game/questions');

const PORT = Number(process.env.PORT) || 3000;
const sec = (name, def) => (Number(process.env[name]) > 0 ? Number(process.env[name]) : def) * 1000;
const CFG = {
  TOTAL_MS: sec('ADVERSE_TOTAL_SEC', 600),     // 10:00 de partida completa
  PREP_MS: sec('ADVERSE_PREP_SEC', 60),        // 1:00 preparación y reparto
  CLOSING_MS: sec('ADVERSE_CLOSING_SEC', 120), // 2:00 cierre y clasificación
  TURN_MS: sec('ADVERSE_TURN_SEC', 15),        // 15 s para jugar carta
  ANSWER_MS: sec('ADVERSE_ANSWER_SEC', 15),    // 15 s para debatir y responder
  REVEAL_MS: sec('ADVERSE_REVEAL_SEC', 6),     // resultado visible
};
const COLORS = ['rojo', 'azul', 'verde', 'amarillo'];
const COLOR_NAMES = { rojo: 'Rojo', azul: 'Azul', verde: 'Verde', amarillo: 'Amarillo' };
const SPECIAL_INFO = {
  detective: { name: 'Detective', icon: '🔍' },
  target: { name: 'Target', icon: '🏹' },
  estrategia: { name: 'Estrategia', icon: '♟️' },
  comparacion: { name: 'Comparación', icon: '⚖️' },
  sorpresa: { name: 'Publicidad sorpresa', icon: '🎁' },
  desafio: { name: 'Desafío', icon: '⚔️' },
};
const ACTION_NAMES = { draw2: '+2', skip: 'Salto', reverse: 'Reversa', wild: 'Comodín', wild4: '+4' };

const rooms = new Map();
const now = () => Date.now();
const rid = (n = 18) => crypto.randomBytes(n).toString('hex');
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function newCode() {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let c;
  do { c = Array.from({ length: 5 }, () => A[crypto.randomInt(A.length)]).join(''); } while (rooms.has(c));
  return c;
}

/* ---------------- Mazo ---------------- */
function buildDeck() {
  const d = [];
  let n = 0;
  const add = (c) => d.push({ id: 'k' + (n++), ...c });
  for (const color of COLORS) {
    const cs = CONCEPTS[color];
    const values = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    values.forEach((value, i) => {
      const [concept, label, icon] = cs[i % cs.length];
      add({ color, kind: 'num', value, concept, label, icon });
    });
    for (let i = 0; i < 2; i++) {
      add({ color, kind: 'draw2' });
      add({ color, kind: 'skip' });
      add({ color, kind: 'reverse' });
    }
    add({ color, kind: 'sorpresa' });
  }
  const colored = { detective: 'rojo', target: 'azul', comparacion: 'verde', estrategia: 'amarillo' };
  for (const [kind, color] of Object.entries(colored)) for (let i = 0; i < 2; i++) add({ color, kind });
  for (let i = 0; i < 4; i++) { add({ color: null, kind: 'wild' }); add({ color: null, kind: 'wild4' }); }
  for (let i = 0; i < 2; i++) add({ color: null, kind: 'desafio' });
  return shuffle(d);
}
const isEdu = (c) => c.kind === 'num' || SPECIAL_INFO[c.kind];
const levelFor = (v) => (v <= 3 ? 1 : v <= 6 ? 2 : 3);
function cardName(c) {
  if (c.kind === 'num') return `${COLOR_NAMES[c.color]} ${c.value} · ${c.label}`;
  if (SPECIAL_INFO[c.kind]) return (c.color ? COLOR_NAMES[c.color] + ' ' : '') + SPECIAL_INFO[c.kind].name;
  return (c.color ? COLOR_NAMES[c.color] + ' ' : '') + ACTION_NAMES[c.kind];
}

/* ---------------- Salas ---------------- */
function createRoom() {
  const room = {
    code: newCode(), hostToken: rid(), createdAt: now(), touchedAt: now(),
    status: 'lobby', teams: [null, null, null, null], clients: new Set(),
    events: [], evSeq: 0, dirty: false,
  };
  resetGame(room);
  rooms.set(room.code, room);
  return room;
}
function resetGame(room) {
  Object.assign(room, {
    status: 'lobby', deck: [], discard: [], currentColor: null, turn: 0, direction: 1,
    phase: null, turnEndsAt: 0, drew: false, pendingEffect: null, question: null, reveal: null,
    startAt: 0, prepEndsAt: 0, playEndsAt: 0, endsAt: 0, endedAt: 0, final: null,
    used: new Set(), warned: new Set(), ready: new Set(),
  });
  for (const t of room.teams) {
    if (!t) continue;
    Object.assign(t, { hand: [], points: 0, correct: 0, wrong: 0, unoDeclared: false, cycle: new Set(), specials: 0 });
    t.members.forEach((m) => Object.assign(m, { answered: 0, correct: 0, wrong: 0 }));
  }
}
function event(room, type, text, extra = {}) {
  room.events.push({ id: ++room.evSeq, type, text, at: now(), ...extra });
  if (room.events.length > 40) room.events.shift();
  room.dirty = true;
}
const participation = (t) => (t.members.length ? Math.round((100 * t.members.filter((m) => m.answered > 0).length) / t.members.length) : 0);
const teamByToken = (room, token) => room.teams.find((t) => t && t.token === token) || null;

/* ---------------- Robar ---------------- */
function drawOne(room) {
  if (!room.deck.length) {
    const top = room.discard.pop();
    room.deck = shuffle(room.discard.map((c) => ({ ...c })));
    room.discard = top ? [top] : [];
    if (room.deck.length) event(room, 'info', '🔄 Se baraja de nuevo la pila de descarte');
  }
  return room.deck.pop() || null;
}
function drawCards(room, team, n) {
  let got = 0;
  for (let i = 0; i < n; i++) {
    const c = drawOne(room);
    if (!c) break;
    team.hand.push(c);
    got++;
  }
  team.unoDeclared = false;
  return got;
}

/* ---------------- Preguntas ---------------- */
function pickQuestion(room, { cat, level, concept, special, hard }) {
  let pool;
  if (special) pool = SPECIALS.filter((s) => s.special === special);
  else if (hard) pool = QUESTIONS.filter((q) => q.level === 3);
  else pool = QUESTIONS.filter((q) => q.cat === cat);
  let unused = pool.filter((q) => !room.used.has(q.id));
  if (!unused.length) {
    // Banco de este tipo agotado: buscar cualquier otra pregunta no usada
    const all = special ? SPECIALS : QUESTIONS;
    unused = all.filter((q) => !room.used.has(q.id));
  }
  if (!unused.length) {
    // Banco completo agotado: empieza un nuevo ciclo del banco
    for (const q of pool) room.used.delete(q.id);
    unused = pool.slice();
  }
  const tiers = [
    unused.filter((q) => q.level === level && q.concept === concept),
    unused.filter((q) => q.level === level),
    unused.filter((q) => q.concept === concept),
    unused,
  ];
  const tier = tiers.find((x) => x.length);
  const q = tier[crypto.randomInt(tier.length)];
  room.used.add(q.id);
  return q;
}
function pickSpeaker(team) {
  let free = team.members.map((_, i) => i).filter((i) => !team.cycle.has(i));
  if (!free.length) { team.cycle.clear(); free = team.members.map((_, i) => i); }
  return free[crypto.randomInt(free.length)];
}
function openQuestion(room, team, q, opts) {
  const order = q.type === 'test' ? shuffle(q.options.map((_, i) => i)) : q.options ? q.options.map((_, i) => i) : null;
  room.question = {
    q, order, teamId: team.id, speaker: pickSpeaker(team), points: opts.points,
    special: opts.special || null, challenger: opts.challenger ?? null,
    startedAt: now(), endsAt: now() + CFG.ANSWER_MS,
  };
  room.phase = 'question';
  room.dirty = true;
}
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim();
function resolveQuestion(room, answer, timeout) {
  const Q = room.question;
  if (!Q) return;
  const q = Q.q;
  let ok = false;
  let given = timeout ? 'Sin respuesta (tiempo agotado)' : '';
  if (!timeout) {
    if (q.type === 'texto') {
      const a = norm(answer);
      given = String(answer || '').slice(0, 80) || '(vacío)';
      ok = !!a && q.accept.some((x) => { const nx = norm(x); return a === nx || (nx.length >= 4 && a.includes(nx)); });
    } else {
      const shown = Number(answer);
      const idx = Q.order[shown];
      given = q.options[idx] ?? '(vacío)';
      ok = idx === q.answer;
    }
  }
  const team = room.teams[Q.teamId];
  const m = team.members[Q.speaker];
  m.answered++;
  ok ? m.correct++ : m.wrong++;
  team.cycle.add(Q.speaker);
  let pointsText = '0 puntos';
  let gain = 0;
  let gainTeam = team;
  if (Q.challenger != null) {
    const ch = room.teams[Q.challenger];
    if (ok) { team.points += 2; team.correct++; gain = 2; pointsText = `${team.name} supera el desafío: +2`; }
    else { ch.points += 3; ch.specials++; team.wrong++; gain = 3; gainTeam = ch; pointsText = `${ch.name} gana el desafío: +3`; }
  } else if (ok) {
    team.points += Q.points; team.correct++; gain = Q.points;
    if (Q.special) team.specials++;
    pointsText = `+${Q.points} puntos`;
  } else team.wrong++;
  const correct = q.type === 'texto' ? q.display : q.options[q.answer];
  room.reveal = {
    ok, timeout: !!timeout, given, correct, exp: q.exp, pointsText, gain, gainTeamId: gain ? gainTeam.id : null,
    teamId: team.id, speakerName: m.name, prompt: q.q, kind: q.kind, special: Q.special, challenger: Q.challenger,
    endsAt: now() + CFG.REVEAL_MS,
  };
  room.question = null;
  room.phase = 'reveal';
  event(room, ok ? 'right' : 'wrong', `${ok ? '✅' : '❌'} ${team.name} (${m.name}) ${ok ? 'acierta' : timeout ? 'se queda sin tiempo' : 'falla'} · ${pointsText}`,
    { teamId: team.id, gain, gainTeamId: gain ? gainTeam.id : null });
}

/* ---------------- Turnos ---------------- */
const step = (room, from, n) => { let i = from; for (let k = 0; k < n; k++) i = (i + room.direction + 4) % 4; return i; };
function startTurn(room, idx) {
  room.turn = idx;
  room.phase = 'play';
  room.drew = false;
  room.turnEndsAt = now() + CFG.TURN_MS;
  room.teams[idx].unoDeclared = false;
  room.dirty = true;
}
function finishTurn(room) {
  const team = room.teams[room.turn];
  room.reveal = null;
  if (team.hand.length === 0) return endGame(room, 'sin-cartas', team.id);
  const eff = room.pendingEffect;
  room.pendingEffect = null;
  let n = 1;
  if (eff === 'skip') {
    const v = room.teams[step(room, room.turn, 1)];
    event(room, 'skip', `⊘ ${v.name} pierde su turno`, { teamId: v.id });
    n = 2;
  } else if (eff === 'reverse') {
    room.direction *= -1;
    event(room, 'reverse', `🔁 ¡Cambio de sentido! Ahora ${room.direction === 1 ? 'horario' : 'antihorario'}`);
  } else if (eff === 'draw2' || eff === 'wild4') {
    const v = room.teams[step(room, room.turn, 1)];
    const k = eff === 'draw2' ? 2 : 4;
    drawCards(room, v, k);
    event(room, eff, `${eff === 'draw2' ? '➕2' : '➕4'} ${v.name} roba ${k} cartas y pierde su turno`, { teamId: v.id });
    n = 2;
  }
  startTurn(room, step(room, room.turn, n));
}
function isPlayable(room, team, card) {
  const top = room.discard[room.discard.length - 1];
  if (card.kind === 'wild' || card.kind === 'desafio') return true;
  if (card.kind === 'wild4') return !team.hand.some((c) => c.id !== card.id && c.color === room.currentColor);
  if (card.color === room.currentColor) return true;
  if (!top) return false;
  if (card.kind === 'num') return top.kind === 'num' && top.value === card.value;
  return card.kind === top.kind;
}

/* ---------------- Inicio y final ---------------- */
function startGame(room) {
  resetGame(room);
  room.deck = buildDeck();
  for (const t of room.teams) drawCards(room, t, 7);
  let first;
  do {
    first = room.deck.pop();
    if (first.kind !== 'num') room.deck.unshift(first);
  } while (first.kind !== 'num');
  room.discard = [first];
  room.currentColor = first.color;
  const t0 = now();
  Object.assign(room, {
    status: 'prep', startAt: t0, prepEndsAt: t0 + CFG.PREP_MS,
    endsAt: t0 + CFG.TOTAL_MS, playEndsAt: t0 + CFG.TOTAL_MS - CFG.CLOSING_MS, phase: null,
  });
  event(room, 'start', '🃏 ¡Cartas repartidas! 7 cartas por equipo. Preparación en marcha');
}
function beginPlay(room) {
  room.status = 'play';
  room.turn = 0;
  room.direction = 1;
  startTurn(room, 0);
  event(room, 'go', `▶️ ¡Empieza el juego! Abre ${room.teams[0].name}`);
}
function endGame(room, reason, winnerId = null) {
  if (room.status === 'ended') return;
  const t = now();
  room.status = 'ended';
  room.endedAt = t;
  room.question = null;
  room.reveal = null;
  room.phase = null;
  const teams = room.teams.slice();
  const rank = teams.sort((a, b) => b.points - a.points || b.correct - a.correct || participation(b) - participation(a) || a.hand.length - b.hand.length);
  if (winnerId != null) {
    const w = rank.findIndex((x) => x.id === winnerId);
    rank.unshift(rank.splice(w, 1)[0]);
  }
  room.final = {
    reason, winnerId: rank[0].id, playedMs: Math.min(t - room.startAt, CFG.TOTAL_MS),
    ranking: rank.map((x) => x.id),
  };
  event(room, 'end', reason === 'sin-cartas'
    ? `🏆 ¡${rank[0].name} se ha quedado sin cartas y gana AD-VERSE!`
    : `🏆 ¡Tiempo! Gana ${rank[0].name} con ${rank[0].points} puntos`, { teamId: rank[0].id });
}

/* ---------------- Acciones ---------------- */
class GameError extends Error {}
const must = (cond, msg) => { if (!cond) throw new GameError(msg); };

function act(room, team, body) {
  const type = body.type;
  if (type === 'ready') {
    must(room.status === 'prep', 'La preparación ya ha terminado');
    room.ready.add(team.id);
    event(room, 'info', `👍 ${team.name} está listo`, { teamId: team.id });
    if (room.ready.size === 4) { room.prepEndsAt = now(); beginPlay(room); }
    return;
  }
  if (type === 'continue') {
    must(room.status === 'play' && room.phase === 'reveal', 'No hay nada que continuar');
    must(room.reveal.teamId === team.id || room.turn === team.id, 'Solo el equipo implicado puede continuar');
    return finishTurn(room);
  }
  must(room.status === 'play', room.status === 'prep' ? 'Aún estamos en preparación' : 'La partida no está en juego');
  if (type === 'answer') {
    must(room.phase === 'question' && room.question.teamId === team.id, 'No te toca responder');
    return resolveQuestion(room, body.answer, false);
  }
  must(room.turn === team.id, '⛔ No es vuestro turno');
  must(room.phase === 'play', 'Espera a que termine la pregunta');
  if (type === 'uno') {
    must(team.hand.length === 2, 'Solo podéis cantar ¡UNO! cuando tenéis 2 cartas, antes de jugar la penúltima');
    team.unoDeclared = true;
    event(room, 'uno', `📣 ¡${team.name} canta UNO!`, { teamId: team.id });
    return;
  }
  if (type === 'draw') {
    must(!room.drew, 'Ya habéis robado este turno');
    const got = drawCards(room, team, 1);
    room.drew = true;
    event(room, 'draw', `🂠 ${team.name} roba una carta`, { teamId: team.id, n: got });
    return;
  }
  if (type === 'pass') {
    must(room.drew, 'Primero tenéis que robar una carta');
    event(room, 'pass', `⏭️ ${team.name} pasa turno`, { teamId: team.id });
    return finishTurn(room);
  }
  if (type === 'play') {
    const card = team.hand.find((c) => c.id === body.cardId);
    must(card, 'Esa carta no está en vuestra mano');
    must(isPlayable(room, team, card), card.kind === 'wild4'
      ? 'El +4 solo se puede jugar si no tenéis cartas del color actual'
      : 'Esa carta no coincide en color ni en símbolo');
    if (!card.color) must(COLORS.includes(body.color), 'Elige un color');
    let target = null;
    if (card.kind === 'desafio') {
      target = room.teams[Number(body.target)];
      must(target && target.id !== team.id, 'Elige a qué equipo desafiáis');
    }
    team.hand.splice(team.hand.indexOf(card), 1);
    room.discard.push(card);
    room.currentColor = card.color || body.color;
    event(room, 'play', `🃏 ${team.name} juega ${cardName(card)}${card.color ? '' : ` y elige ${COLOR_NAMES[room.currentColor]}`}`,
      { teamId: team.id, card, kind: card.kind });
    if (team.hand.length === 1) {
      if (!team.unoDeclared) {
        drawCards(room, team, 2);
        event(room, 'penalty', `🚨 ${team.name} no cantó ¡UNO! y roba 2 cartas de penalización`, { teamId: team.id });
      } else event(room, 'last', `⚠️ ¡ÚLTIMA CARTA! ${team.name} solo tiene una carta`, { teamId: team.id });
    }
    team.unoDeclared = false;
    if (card.kind === 'num') {
      return openQuestion(room, team, pickQuestion(room, { cat: card.color, level: levelFor(card.value), concept: card.concept }), { points: 2 });
    }
    if (card.kind === 'desafio') {
      event(room, 'challenge', `⚔️ ${team.name} desafía a ${target.name}`, { teamId: team.id });
      return openQuestion(room, target, pickQuestion(room, { hard: true }), { points: 2, special: 'desafio', challenger: team.id });
    }
    if (SPECIAL_INFO[card.kind]) {
      return openQuestion(room, team, pickQuestion(room, { special: card.kind }), { points: 3, special: card.kind });
    }
    room.pendingEffect = card.kind === 'wild' ? null : card.kind;
    return finishTurn(room);
  }
  throw new GameError('Acción desconocida');
}

/* ---------------- Reloj del servidor ---------------- */
const WARNINGS = [
  [5 * 60e3, 'warn5', '⏱️ AVISO DE TIEMPO: quedan 5 minutos'],
  [2 * 60e3, 'warn2', '⏳ TIEMPO LIMITADO: quedan 2 minutos · fin del juego, ¡cierre y clasificación!'],
  [30e3, 'warn30', '🚨 AVISO FINAL: últimos 30 segundos'],
];
function tick() {
  const t = now();
  for (const room of rooms.values()) {
    try {
      if (room.status === 'prep' && t >= room.prepEndsAt) beginPlay(room);
      if (room.status === 'play' && t >= room.playEndsAt) endGame(room, 'tiempo');
      if (room.startAt && (room.status !== 'ended' || room.final?.reason === 'tiempo')) {
        const left = room.endsAt - t;
        const scale = CFG.TOTAL_MS / 600e3; // 1 en una partida real de 10:00
        for (const [ms0, key, text] of WARNINGS) {
          const ms = ms0 * scale;
          if (left <= ms && left > 0 && !room.warned.has(key)) {
            room.warned.add(key);
            event(room, 'warning', text, { key });
          }
        }
        if (left <= 0 && room.status === 'ended' && !room.warned.has('closed')) {
          room.warned.add('closed');
          event(room, 'closed', '🔚 Se acabaron los 10 minutos. ¡Gracias por jugar!');
        }
      }
      if (room.status === 'play') {
        if (room.phase === 'play' && t >= room.turnEndsAt) {
          const team = room.teams[room.turn];
          if (!room.drew) drawCards(room, team, 1);
          event(room, 'timeout', `⏰ ${team.name} se queda sin tiempo${room.drew ? '' : ' y roba una carta'}`, { teamId: team.id });
          finishTurn(room);
        } else if (room.phase === 'question' && t >= room.question.endsAt) resolveQuestion(room, null, true);
        else if (room.phase === 'reveal' && t >= room.reveal.endsAt) finishTurn(room);
      }
    } catch (e) { console.error('tick', room.code, e); }
    if (room.dirty) broadcast(room);
    if (t - room.touchedAt > 4 * 3600e3 && room.clients.size === 0) rooms.delete(room.code);
  }
}
setInterval(tick, 200);

/* ---------------- Vistas (lo que ve cada ordenador) ---------------- */
function publicQuestion(room) {
  const Q = room.question;
  if (!Q) return null;
  const q = Q.q;
  const t = room.teams[Q.teamId];
  return {
    id: q.id, kind: q.kind, special: Q.special, cat: q.cat, level: q.level, type: q.type, prompt: q.q,
    options: Q.order ? Q.order.map((i) => q.options[i]) : null, visual: q.visual || null, ficticio: !!q.ficticio,
    teamId: Q.teamId, speaker: Q.speaker, speakerName: t.members[Q.speaker].name, endsAt: Q.endsAt,
    points: Q.points, challenger: Q.challenger,
  };
}
function publicState(room) {
  return {
    code: room.code, status: room.status, serverNow: now(),
    startAt: room.startAt, prepEndsAt: room.prepEndsAt, playEndsAt: room.playEndsAt, endsAt: room.endsAt, endedAt: room.endedAt,
    totalMs: CFG.TOTAL_MS, cfg: { turn: CFG.TURN_MS, answer: CFG.ANSWER_MS, prep: CFG.PREP_MS, reveal: CFG.REVEAL_MS },
    teams: room.teams.map((t) => t && {
      id: t.id, color: t.color, name: t.name, count: t.hand.length, points: t.points, correct: t.correct, wrong: t.wrong,
      specials: t.specials, participation: participation(t), connected: t.connected > 0, ready: room.ready.has(t.id),
      unoDeclared: t.unoDeclared, members: t.members.map((m) => ({ ...m })),
    }),
    turn: room.turn, direction: room.direction, phase: room.phase, turnEndsAt: room.turnEndsAt,
    currentColor: room.currentColor, top: room.discard[room.discard.length - 1] || null,
    discardCount: room.discard.length, deckCount: room.deck.length,
    question: publicQuestion(room), reveal: room.reveal, events: room.events.slice(-15), final: room.final,
    presenters: [...room.clients].filter((c) => c.teamId == null).length,
  };
}
function viewFor(room, client) {
  const s = publicState(room);
  s.isHost = client.isHost;
  if (client.teamId == null) { s.role = 'presentador'; return s; }
  const t = room.teams[client.teamId];
  if (!t || t.token !== client.token) return { kicked: true };
  s.role = 'equipo';
  s.me = t.id;
  s.hand = t.hand;
  const myTurn = room.status === 'play' && room.turn === t.id && room.phase === 'play';
  s.playable = myTurn ? t.hand.filter((c) => isPlayable(room, t, c)).map((c) => c.id) : [];
  s.canDraw = myTurn && !room.drew;
  s.canPass = myTurn && room.drew;
  s.canUno = myTurn && t.hand.length === 2 && !t.unoDeclared;
  return s;
}
function send(client, room) {
  try { client.res.write(`data: ${JSON.stringify(viewFor(room, client))}\n\n`); } catch { /* cliente cerrado */ }
}
function broadcast(room) {
  room.dirty = false;
  room.touchedAt = now();
  for (const c of room.clients) send(c, room);
}

/* ---------------- HTTP ---------------- */
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };
function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let d = '';
    req.on('data', (c) => { d += c; if (d.length > 1e5) { reject(new GameError('Petición demasiado grande')); req.destroy(); } });
    req.on('end', () => { try { resolve(d ? JSON.parse(d) : {}); } catch { reject(new GameError('JSON no válido')); } });
  });
}
const getRoom = (code) => rooms.get(String(code || '').toUpperCase().trim());
const clean = (s, n) => String(s || '').replace(/[<>]/g, '').trim().slice(0, n);

async function api(req, res, url) {
  const p = url.pathname;
  if (req.method === 'GET' && p === '/api/stream') {
    const room = getRoom(url.searchParams.get('code'));
    if (!room) return json(res, 404, { error: 'Esa partida no existe' });
    const token = url.searchParams.get('token') || '';
    const host = url.searchParams.get('host') || '';
    const team = token ? teamByToken(room, token) : null;
    if (token && !team) return json(res, 403, { error: 'Vuestro equipo ya no está en esta partida' });
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 1500\n\n');
    const client = { res, teamId: team ? team.id : null, token, isHost: host === room.hostToken };
    room.clients.add(client);
    if (team) team.connected = (team.connected || 0) + 1;
    room.dirty = true;
    send(client, room);
    const hb = setInterval(() => { try { res.write(': hb\n\n'); } catch { /* */ } }, 15000);
    req.on('close', () => {
      clearInterval(hb);
      room.clients.delete(client);
      if (team) team.connected = Math.max(0, (team.connected || 1) - 1);
      room.dirty = true;
    });
    return;
  }
  if (req.method === 'GET' && p === '/api/room') {
    const room = getRoom(url.searchParams.get('code'));
    if (!room) return json(res, 404, { error: 'No existe ninguna partida con ese código' });
    return json(res, 200, { code: room.code, status: room.status, free: COLORS.filter((_, i) => !room.teams[i]) });
  }
  if (req.method !== 'POST') return json(res, 404, { error: 'No encontrado' });
  const body = await readBody(req);
  if (p === '/api/create') {
    const room = createRoom();
    return json(res, 200, { code: room.code, hostToken: room.hostToken });
  }
  const room = getRoom(body.code);
  if (!room) return json(res, 404, { error: 'No existe ninguna partida con ese código' });
  room.touchedAt = now();
  const isHost = body.hostToken && body.hostToken === room.hostToken;
  if (p === '/api/join') {
    must(room.status === 'lobby', 'La partida ya ha empezado');
    const idx = COLORS.indexOf(body.color);
    must(idx >= 0, 'Elige un color');
    must(!room.teams[idx], 'Ese color ya está ocupado. Elige otro.');
    const name = clean(body.name, 24);
    must(name.length >= 2, 'El nombre del equipo debe tener al menos 2 letras');
    must(!room.teams.some((t) => t && t.name.toLowerCase() === name.toLowerCase()), 'Ya hay un equipo con ese nombre');
    const members = (Array.isArray(body.members) ? body.members : []).map((m) => clean(m, 20)).filter(Boolean);
    must(members.length >= 2 && members.length <= 6, 'Cada equipo necesita entre 2 y 6 integrantes con nombre');
    must(new Set(members.map((m) => m.toLowerCase())).size === members.length, 'Hay integrantes con el mismo nombre');
    const team = { id: idx, color: COLORS[idx], name, token: rid(), connected: 0, members: members.map((n) => ({ name: n })) };
    room.teams[idx] = team;
    resetGame(room);
    event(room, 'join', `🙌 ${name} se une como equipo ${COLOR_NAMES[team.color]}`, { teamId: idx });
    return json(res, 200, { token: team.token, teamId: idx });
  }
  if (p === '/api/kick') {
    must(isHost, 'Solo el anfitrión puede quitar equipos');
    must(room.status === 'lobby', 'Solo se pueden quitar equipos antes de empezar');
    const t = room.teams[Number(body.teamId)];
    must(t, 'Ese equipo no existe');
    room.teams[t.id] = null;
    event(room, 'info', `🚪 ${t.name} ha salido de la sala`);
    return json(res, 200, { ok: true });
  }
  if (p === '/api/start') {
    must(isHost, 'Solo el anfitrión puede iniciar la partida');
    must(room.status === 'lobby', 'La partida ya está en marcha');
    must(room.teams.every(Boolean), 'Faltan equipos: deben conectarse los cuatro');
    startGame(room);
    return json(res, 200, { ok: true });
  }
  if (p === '/api/skip-prep') {
    must(isHost, 'Solo el anfitrión puede saltar la preparación');
    must(room.status === 'prep', 'No estamos en preparación');
    room.prepEndsAt = now();
    beginPlay(room);
    return json(res, 200, { ok: true });
  }
  if (p === '/api/rematch') {
    must(isHost || teamByToken(room, body.token), 'No perteneces a esta partida');
    must(room.status === 'ended', 'La partida todavía no ha terminado');
    resetGame(room);
    event(room, 'info', '🔁 ¡Revancha! Volvemos a la sala con los mismos equipos');
    return json(res, 200, { ok: true });
  }
  if (p === '/api/action') {
    const team = teamByToken(room, body.token);
    must(team, 'Equipo no reconocido');
    act(room, team, body);
    return json(res, 200, { ok: true });
  }
  return json(res, 404, { error: 'No encontrado' });
}

function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/' || !path.extname(rel)) rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('No encontrado'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url);
  try {
    await api(req, res, url);
    const room = getRoom(url.searchParams.get('code'));
    if (room && room.dirty) broadcast(room);
  } catch (e) {
    if (e instanceof GameError) return json(res, 400, { error: e.message });
    console.error(e);
    json(res, 500, { error: 'Error interno del servidor' });
  } finally {
    for (const r of rooms.values()) if (r.dirty) broadcast(r);
  }
});
server.requestTimeout = 0;
server.listen(PORT, '0.0.0.0', () => {
  const nets = require('os').networkInterfaces();
  const ips = Object.values(nets).flat().filter((n) => n && n.family === 'IPv4' && !n.internal).map((n) => n.address);
  console.log('\n  🃏  AD-VERSE en marcha');
  console.log(`  ➜  En este ordenador:  http://localhost:${PORT}`);
  for (const ip of ips) console.log(`  ➜  En la misma red:    http://${ip}:${PORT}`);
  console.log('');
});
module.exports = { server, rooms, CFG };
