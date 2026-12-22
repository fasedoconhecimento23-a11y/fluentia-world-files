import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  buildDeck,
  countDue,
  makeAttempt,
} from '../src/engine.js';
import {
  STATE_VERSION,
  applyAttempt,
  continueSession,
  createEmptyState,
  endSession,
  serializeState,
  sessionStats,
  setDraft,
  setPreferredDirection,
  startSession,
  submitResponse,
  validateStoredState,
} from '../src/state.js';

const rawDeck = JSON.parse(readFileSync(new URL('../data/demo-deck.json', import.meta.url), 'utf8'));
const deck = buildDeck(rawDeck.senses);
const T0 = Date.parse('2026-12-21T10:00:00.000Z');

function idGenerator(prefix = 'id') {
  let n = 0;
  return () => `${prefix}-${++n}`;
}

function newSession(direction = 'all', at = T0, state = createEmptyState()) {
  return startSession(state, { deck, direction, now: at, createId: idGenerator('s') });
}

test('startSession escolhe a primeira pergunta pela ordem da fila e marca-a como vista', () => {
  const result = newSession();
  assert.equal(result.started, true);
  const session = result.state.session;
  assert.equal(session.current.key, 'bank-institution:en-pt');
  assert.deepEqual(session.seenKeys, ['bank-institution:en-pt']);
  assert.equal(session.draft, '');
  assert.equal(session.direction, 'all');
  assert.equal(session.startedAt, '2026-12-21T10:00:00.000Z');
  assert.equal(session.answeredAttemptIds.length, 0);
});

test('não é possível iniciar outra sessão enquanto houver uma pergunta em curso', () => {
  const first = newSession();
  const second = startSession(first.state, { deck, direction: 'all', now: T0 + 1000, createId: idGenerator('x') });
  assert.equal(second.started, false);
  assert.equal(second.reason, 'SESSION_ACTIVE');
  assert.equal(second.state, first.state);
});

test('sem cartões elegíveis, startSession devolve NO_CARDS e não cria sessão', () => {
  // Responde a todos os cartões de EN→PT corretamente: ficam todos no futuro.
  let state = createEmptyState();
  const now = T0;
  for (const card of deck.cards.filter((c) => c.direction === 'en-pt')) {
    const attempt = makeAttempt(state, card, card.sense.pt, { now, attemptId: `bulk-${card.key}` });
    state = applyAttempt(state, attempt).state;
  }
  const result = startSession(state, { deck, direction: 'en-pt', now: now + 1000, createId: idGenerator('n') });
  assert.equal(result.started, false);
  assert.equal(result.reason, 'NO_CARDS');
  assert.equal(result.state.session, null);
});

test('submeter duas vezes a mesma pergunta conta uma só tentativa', () => {
  const started = newSession('en-pt');
  const state = started.state;
  const attemptId = state.session.current.attemptId;
  const first = submitResponse(state, deck, { response: 'banco', now: T0 + 5000 });
  assert.equal(first.ok, true);
  assert.equal(first.applied, true);
  assert.equal(first.correct, true);
  assert.equal(first.state.attempts.length, 1);
  assert.equal(first.state.attempts[0].id, attemptId);
  assert.equal(first.state.session.draft, '');
  assert.deepEqual(first.state.session.answeredAttemptIds, [attemptId]);
  assert.equal(first.state.progress['bank-institution:en-pt'].step, 1);

  const second = submitResponse(first.state, deck, { response: 'banco', now: T0 + 5001 });
  assert.equal(second.ok, true);
  assert.equal(second.applied, false);
  assert.equal(second.duplicate, true);
  assert.equal(second.state, first.state);
  assert.equal(second.state.attempts.length, 1);
  assert.equal(second.state.session.answeredAttemptIds.length, 1);
});

test('a segunda submissão também é ignorada se trouxer outra resposta', () => {
  const started = newSession('en-pt');
  const first = submitResponse(started.state, deck, { response: 'banco', now: T0 });
  const second = submitResponse(first.state, deck, { response: 'errado', now: T0 + 1000 });
  assert.equal(second.duplicate, true);
  assert.equal(second.state.attempts.length, 1);
  assert.equal(second.state.attempts[0].response, 'banco');
  assert.equal(second.state.attempts[0].correct, true);
});

test('continueSession não avança sem resposta e não salta perguntas', () => {
  const started = newSession('en-pt');
  const blocked = continueSession(started.state, deck, { now: T0 + 1000, createId: idGenerator('c') });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.advanced, false);
  assert.equal(blocked.reason, 'UNANSWERED');
  assert.equal(blocked.state, started.state);

  const answered = submitResponse(started.state, deck, { response: 'banco', now: T0 + 1000 });
  const moved = continueSession(answered.state, deck, { now: T0 + 2000, createId: idGenerator('c') });
  assert.equal(moved.advanced, true);
  assert.equal(moved.finished, false);
  assert.equal(moved.state.session.current.key, 'bank-river:en-pt');
  assert.deepEqual(moved.state.session.seenKeys, ['bank-institution:en-pt', 'bank-river:en-pt']);
  assert.equal(moved.state.session.draft, '');

  // Duplo toque em Continuar: a nova pergunta ainda não foi respondida.
  const again = continueSession(moved.state, deck, { now: T0 + 2100, createId: idGenerator('c') });
  assert.equal(again.advanced, false);
  assert.equal(again.reason, 'UNANSWERED');
  assert.equal(again.state.session.current.key, 'bank-river:en-pt');
});

test('sessão completa: 12 cartões EN→PT, erro não reaparece na sessão e volta aos 10 minutos', () => {
  let state = newSession('en-pt').state;
  const now = T0;
  const nextId = idGenerator('continue');
  let steps = 0;
  while (state.session.current) {
    const key = state.session.current.key;
    const card = deck.byKey.get(key);
    const response = steps === 0 ? 'resposta errada' : card.sense.pt;
    const result = submitResponse(state, deck, { response, now: now + steps * 60_000 });
    assert.equal(result.applied, true);
    state = result.state;
    const moved = continueSession(state, deck, { now: now + steps * 60_000 + 500, createId: nextId });
    assert.equal(moved.advanced, true);
    state = moved.state;
    steps += 1;
  }
  assert.equal(steps, 12);
  assert.equal(state.session.current, null);
  assert.equal(state.session.seenKeys.length, 12);
  assert.equal(new Set(state.session.seenKeys).size, 12);
  assert.equal(state.attempts.length, 12);
  assert.deepEqual(sessionStats(state), { answered: 12, correct: 11, wrong: 1 });
  assert.equal(countDue(deck.cards, state.progress, now + 5 * 60_000, { direction: 'en-pt' }), 0);

  // Logo após a sessão (5 min): o cartão errado ainda não venceu.
  const tooEarly = startSession(state, { deck, direction: 'en-pt', now: now + 5 * 60_000, createId: idGenerator('n') });
  assert.equal(tooEarly.started, false);
  assert.equal(tooEarly.reason, 'NO_CARDS');
  assert.equal(countDue(deck.cards, state.progress, now + 5 * 60_000, { direction: 'en-pt' }), 0);

  // Aos 10 minutos: só o cartão errado está vencido, e volta numa sessão nova.
  const later = now + 10 * 60_000;
  assert.equal(countDue(deck.cards, state.progress, later, { direction: 'en-pt' }), 1);
  const retry = startSession(state, { deck, direction: 'en-pt', now: later, createId: idGenerator('n') });
  assert.equal(retry.started, true);
  assert.equal(retry.state.session.current.key, 'bank-institution:en-pt');
  assert.equal(retry.state.session.id === state.session.id, false);
  assert.equal(retry.state.session.answeredAttemptIds.length, 0);
});

test('setDraft guarda o rascunho só enquanto a pergunta não foi respondida', () => {
  const started = newSession('en-pt');
  const draft = setDraft(started.state, 'ban');
  assert.equal(draft.changed, true);
  assert.equal(draft.state.session.draft, 'ban');
  const answered = submitResponse(draft.state, deck, { response: 'ban', now: T0 + 1000 });
  const afterAnswer = setDraft(answered.state, 'outra coisa');
  assert.equal(afterAnswer.changed, false);
  assert.equal(afterAnswer.state.session.draft, '');
});

test('endSession volta ao início sem apagar tentativas', () => {
  const started = newSession('en-pt');
  const answered = submitResponse(started.state, deck, { response: 'banco', now: T0 });
  const ended = endSession(answered.state);
  assert.equal(ended.ended, true);
  assert.equal(ended.state.session, null);
  assert.equal(ended.state.attempts.length, 1);
  assert.equal(ended.state.progress['bank-institution:en-pt'].step, 1);
});

test('o estado guardado tem versão, progresso, sessão e rascunho, e é validado ao restaurar', () => {
  let state = newSession('en-pt').state;
  state = setDraft(state, 'rascunho').state;
  state = submitResponse(state, deck, { response: 'banco', now: T0 }).state;
  const moved = continueSession(state, deck, { now: T0 + 1000, createId: idGenerator('c') }).state;
  const withDraft = setDraft(moved, 'mar').state;
  const saved = serializeState(withDraft);
  assert.equal(saved.stateVersion, STATE_VERSION);
  assert.equal(saved.progress['bank-institution:en-pt'].step, 1);
  assert.equal(saved.session.draft, 'mar');
  assert.equal(saved.session.current.key, 'bank-river:en-pt');
  assert.equal(saved.attempts.length, 1);

  // Simula ida e volta pelo JSON do armazenamento.
  const roundTrip = JSON.parse(JSON.stringify(saved));
  const restored = validateStoredState(roundTrip);
  assert.equal(restored.ok, true);
  assert.deepEqual(restored.state.attempts, withDraft.attempts);
  assert.deepEqual(restored.state.progress, withDraft.progress);
  assert.deepEqual(restored.state.session, withDraft.session);

  // O progresso guardado é ignorado: recalcula-se a partir das tentativas.
  const tampered = { ...roundTrip, progress: { 'bank-institution:en-pt': { step: 5, dueAt: null } } };
  assert.deepEqual(validateStoredState(tampered).state.progress, withDraft.progress);

  // Versão desconhecida ou estrutura inválida são rejeitadas.
  assert.equal(validateStoredState({ ...roundTrip, stateVersion: 2 }).ok, false);
  assert.equal(validateStoredState({ ...roundTrip, stateVersion: '1' }).ok, false);
  assert.equal(validateStoredState({ ...roundTrip, attempts: 'x' }).ok, false);
  assert.equal(validateStoredState({ ...roundTrip, session: { ...roundTrip.session, current: { ...roundTrip.session.current, key: 'inexistente' } } }).ok, false);
  assert.equal(validateStoredState({ ...roundTrip, session: { ...roundTrip.session, seenKeys: [...roundTrip.session.seenKeys, roundTrip.session.seenKeys[0]] } }).ok, false);
  assert.equal(validateStoredState(null).ok, false);
});

test('setPreferredDirection aceita all, en-pt e pt-en e rejeita o resto', () => {
  const base = createEmptyState();
  assert.equal(setPreferredDirection(base, 'en-pt').preferences.direction, 'en-pt');
  assert.equal(setPreferredDirection(base, 'pt-en').preferences.direction, 'pt-en');
  assert.equal(setPreferredDirection(base, 'all').preferences.direction, 'all');
  assert.throws(() => setPreferredDirection(base, 'xx'), RangeError);
});
