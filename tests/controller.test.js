import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { buildDeck, makeAttempt } from '../src/engine.js';
import { applyAttempt, createEmptyState } from '../src/state.js';
import { createStorage, STORAGE_KEY } from '../src/storage.js';
import { exportState } from '../src/portability.js';
import {
  WARNING_CORRUPT,
  WARNING_READ,
  WARNING_SAVE,
  createController,
} from '../web/controller.js';

const rawDeck = JSON.parse(readFileSync(new URL('../data/demo-deck.json', import.meta.url), 'utf8'));
const deck = buildDeck(rawDeck.senses);
const T0 = Date.parse('2026-12-21T10:00:00.000Z');

function memoryBackend() {
  const map = new Map();
  return {
    map,
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

function throwingBackend(message = 'SecurityError: acesso negado') {
  const fail = () => {
    const error = new Error(message);
    error.name = 'SecurityError';
    throw error;
  };
  return { getItem: fail, setItem: fail, removeItem: fail };
}

function setup(options = {}) {
  const backend = options.backend ?? memoryBackend();
  const clock = { t: options.t ?? T0 };
  let n = 0;
  const prefix = options.prefix ?? 'id';
  const make = () =>
    createController({
      deck,
      storage: createStorage(backend, STORAGE_KEY),
      now: () => clock.t,
      newId: () => `${prefix}-${++n}`,
    });
  return { backend, clock, make };
}

function backupWith(entries, now = T0) {
  let state = createEmptyState();
  for (const entry of entries) {
    const card = deck.byKey.get(entry.key);
    const attempt = makeAttempt(state, card, entry.response, { now: entry.at, attemptId: entry.id });
    state = applyAttempt(state, attempt).state;
  }
  return { json: JSON.stringify(exportState(state, { now })) };
}

function controllerWithState(entries, { backend = memoryBackend(), t = T0 } = {}) {
  // Coloca tentativas no armazenamento local para simular progresso já existente.
  let state = createEmptyState();
  for (const entry of entries) {
    const card = deck.byKey.get(entry.key);
    const attempt = makeAttempt(state, card, entry.response, { now: entry.at, attemptId: entry.id });
    state = applyAttempt(state, attempt).state;
  }
  const saved = {
    stateVersion: 1,
    attempts: state.attempts,
    progress: state.progress,
    session: null,
    preferences: { direction: 'all' },
  };
  backend.setItem(STORAGE_KEY, JSON.stringify(saved));
  const clock = { t };
  let n = 0;
  const ctrl = createController({
    deck,
    storage: createStorage(backend, STORAGE_KEY),
    now: () => clock.t,
    newId: () => `live-${++n}`,
  });
  return { ctrl, backend, clock };
}

/* ---------------------------------------------------------------- contadores e direção */

test('o ecrã inicial mostra o número de cartões a rever e deixa escolher a direção', () => {
  const { make, backend } = setup();
  const c = make();
  const home = c.getView();
  assert.equal(home.screen, 'home');
  assert.equal(home.dueCount, 24);
  assert.deepEqual(home.dueCounts, { all: 24, 'en-pt': 12, 'pt-en': 12 });

  assert.equal(c.setDirection('en-pt').ok, true);
  let view = c.getView();
  assert.equal(view.direction, 'en-pt');
  assert.equal(view.dueCount, 12);
  assert.equal(view.dueCounts.all, 24);

  c.setDirection('pt-en');
  view = c.getView();
  assert.equal(view.dueCount, 12);

  // A preferência fica guardada localmente.
  const saved = JSON.parse(backend.map.get(STORAGE_KEY));
  assert.equal(saved.preferences.direction, 'pt-en');
  const reloaded = make();
  assert.equal(reloaded.getView().direction, 'pt-en');
});

test('não é possível mudar a direção com uma sessão em curso', () => {
  const { make } = setup();
  const c = make();
  c.setDirection('en-pt');
  c.start();
  const result = c.setDirection('pt-en');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'SESSION_ACTIVE');
  assert.equal(c.getView().screen, 'question');
  assert.equal(c.getView().question.direction, 'en-pt');
});

test('a sessão mostra a pergunta, corrige e explica a tradução', () => {
  const { make } = setup();
  const c = make();
  c.setDirection('en-pt');
  const started = c.start();
  assert.equal(started.ok, true);
  let view = c.getView();
  assert.equal(view.screen, 'question');
  assert.equal(view.question.key, 'bank-institution:en-pt');
  assert.equal(view.question.term, 'bank');
  assert.equal(view.question.answer, undefined);
  assert.equal(view.draft, '');
  assert.equal(view.session.remainingToAnswer, 12);

  c.typeDraft('ban');
  view = c.getView();
  assert.equal(view.draft, 'ban');

  const result = c.submitAnswer('banco');
  assert.equal(result.ok, true);
  assert.equal(result.applied, true);
  assert.equal(result.correct, true);
  view = c.getView();
  assert.equal(view.screen, 'feedback');
  assert.equal(view.feedback.correct, true);
  assert.equal(view.feedback.expected, 'banco');
  assert.equal(view.feedback.response, 'banco');
  assert.ok(view.feedback.explanation.includes('instituição'));
  assert.ok(view.feedback.explanation.includes('margem'));
  assert.match(view.feedback.dueLabel, /1 dia/);
  assert.equal(view.session.remaining, 11);
  assert.equal(view.session.answered, 1);
  assert.equal(view.session.correct, 1);
});

test('a resposta errada explica a tradução e agenda 10 minutos sem voltar à mesma sessão', () => {
  const { make, clock } = setup();
  const c = make();
  c.setDirection('pt-en');
  c.start();
  // Primeira pergunta PT→EN: bank-institution:pt-en ("banco").
  assert.equal(c.getView().question.key, 'bank-institution:pt-en');
  const wrong = c.submitAnswer('margem');
  assert.equal(wrong.correct, false);
  const view = c.getView();
  assert.equal(view.feedback.correct, false);
  assert.equal(view.feedback.expected, 'bank');
  assert.match(view.feedback.dueLabel, /10 minutos/);
  assert.match(view.feedback.dueLabel, /não reaparece nesta sessão/);
  assert.equal(view.session.wrong, 1);

  // Avança por todos os cartões de PT→EN: o cartão errado não volta.
  c.next();
  const seen = new Set(['bank-institution:pt-en']);
  let guard = 0;
  while (c.getView().screen === 'question') {
    const key = c.getView().question.key;
    seen.add(key);
    const card = deck.byKey.get(key);
    c.submitAnswer(card.sense.en);
    c.next();
    guard += 1;
    assert.ok(guard < 20);
  }
  assert.equal(guard, 11);
  assert.equal(seen.size, 12);
  assert.equal(c.getView().screen, 'summary');
  assert.equal(c.getView().session.answered, 12);
  assert.equal(c.getView().session.correct, 11);
  assert.equal(c.getView().session.wrong, 1);

  // 5 minutos depois ainda não há cartões; aos 10 minutos volta só o errado.
  clock.t = T0 + 5 * 60_000;
  assert.equal(c.getView().dueCounts['pt-en'], 0);
  assert.equal(c.start().started, false);
  clock.t = T0 + 10 * 60_000;
  assert.equal(c.getView().dueCounts['pt-en'], 1);
  const restarted = c.start();
  assert.equal(restarted.started, true);
  assert.equal(c.getView().question.key, 'bank-institution:pt-en');
  assert.equal(c.getView().session.remainingToAnswer, 1);
});

/* ---------------------------------------------------------------- retoma e duplo toque */

test('retoma com resposta por enviar: mesma pergunta, rascunho reposto e uma só tentativa', () => {
  const { make, backend } = setup();
  const first = make();
  first.setDirection('en-pt');
  first.start();
  first.typeDraft('ban');
  const before = first.getView();
  assert.equal(before.screen, 'question');
  assert.equal(first.state.attempts.length, 0);

  // Atualizar a página: novo controlador sobre o mesmo armazenamento.
  const reloaded = make();
  const view = reloaded.getView();
  assert.equal(view.screen, 'question');
  assert.equal(view.question.key, before.question.key, 'a pergunta em curso não muda');
  assert.equal(view.draft, 'ban', 'o rascunho é reposto');
  assert.equal(view.session.remainingToAnswer, 12);
  assert.equal(reloaded.state.attempts.length, 0);

  // Enviar a resposta que estava por enviar (o rascunho).
  const submitted = reloaded.submitAnswer(view.draft);
  assert.equal(submitted.applied, true);
  assert.equal(submitted.correct, false, '“ban” ainda não é “banco”');
  assert.equal(reloaded.state.attempts.length, 1);
  assert.equal(reloaded.state.attempts[0].response, 'ban');

  // Atualizar outra vez: aparece o mesmo feedback, não uma pergunta por responder.
  const again = make();
  const feedbackView = again.getView();
  assert.equal(feedbackView.screen, 'feedback');
  assert.equal(feedbackView.question.key, before.question.key);
  assert.equal(feedbackView.feedback.response, 'ban');
  assert.equal(feedbackView.feedback.attemptId, again.state.attempts[0].id);
  assert.equal(again.state.attempts.length, 1);

  // Reenviar depois de atualizar não conta outra vez.
  const duplicate = again.submitAnswer('banco');
  assert.equal(duplicate.duplicate, true);
  assert.equal(again.state.attempts.length, 1);
  assert.equal(again.getView().feedback.correct, false, 'o resultado original mantém-se');
  assert.equal(JSON.parse(backend.map.get(STORAGE_KEY)).attempts.length, 1);
});

test('duplo toque em Responder conta uma só tentativa', () => {
  const { make, backend } = setup();
  const c = make();
  c.setDirection('en-pt');
  c.start();
  c.typeDraft('banco');
  const first = c.submitAnswer('banco');
  const second = c.submitAnswer('banco');
  const third = c.submitAnswer('banco');
  assert.equal(first.applied, true);
  assert.equal(second.duplicate, true);
  assert.equal(second.applied, false);
  assert.equal(third.duplicate, true);
  assert.equal(c.state.attempts.length, 1);
  assert.equal(c.getView().screen, 'feedback');
  assert.equal(c.getView().session.answered, 1);
  assert.equal(JSON.parse(backend.map.get(STORAGE_KEY)).attempts.length, 1);
});

test('duplo toque em Continuar não salta a pergunta seguinte', () => {
  const { make } = setup();
  const c = make();
  c.setDirection('en-pt');
  c.start();
  c.submitAnswer('banco');
  const first = c.next();
  assert.equal(first.advanced, true);
  const second = c.next();
  assert.equal(second.advanced, false);
  assert.equal(second.reason, 'UNANSWERED');
  assert.equal(c.getView().screen, 'question');
  assert.equal(c.getView().question.key, 'bank-river:en-pt');
});

test('sem cartões para rever, start recusa e o ecrã inicial explica', () => {
  const entries = deck.cards.map((card) => ({
    key: card.key,
    response: card.direction === 'en-pt' ? card.sense.pt : card.sense.en,
    at: T0,
    id: `all-${card.key}`,
  }));
  const { ctrl } = controllerWithState(entries, { t: T0 + 60_000 });
  const view = ctrl.getView();
  assert.equal(view.dueCounts.all, 0);
  assert.equal(view.mastered, 0);
  const started = ctrl.start();
  assert.equal(started.started, false);
  assert.equal(started.reason, 'NO_CARDS');
  assert.equal(ctrl.getView().screen, 'home');
});

/* ---------------------------------------------------------------- armazenamento */

test('armazenamento indisponível: a revisão continua e a interface avisa', () => {
  const { make, clock } = setup({ backend: throwingBackend() });
  const c = make();
  let view = c.getView();
  assert.equal(view.screen, 'home');
  assert.equal(view.warning, WARNING_READ);
  assert.equal(view.dueCount, 24);

  c.setDirection('en-pt');
  const started = c.start();
  assert.equal(started.ok, true);
  assert.equal(started.saved, false);
  view = c.getView();
  assert.equal(view.screen, 'question');
  assert.equal(view.warning, WARNING_SAVE);

  const draft = c.typeDraft('banco');
  assert.equal(draft.changed, true);
  assert.equal(draft.saved, false);
  assert.equal(c.getView().draft, 'banco');
  assert.equal(c.getView().warning, WARNING_SAVE);

  const submitted = c.submitAnswer('banco');
  assert.equal(submitted.applied, true);
  assert.equal(submitted.correct, true);
  view = c.getView();
  assert.equal(view.screen, 'feedback');
  assert.equal(view.warning, WARNING_SAVE);
  assert.equal(view.mastered, 0);
  assert.equal(view.session.answered, 1);

  const moved = c.next();
  assert.equal(moved.advanced, true);
  view = c.getView();
  assert.equal(view.screen, 'question');
  assert.equal(view.question.key, 'bank-river:en-pt');
  assert.equal(view.warning, WARNING_SAVE);

  clock.t += 1000;
  c.submitAnswer('margem');
  c.next();
  assert.equal(c.getView().screen, 'question');
  assert.equal(c.state.attempts.length, 2);

  c.finish();
  view = c.getView();
  assert.equal(view.screen, 'home');
  assert.equal(view.warning, WARNING_SAVE);
  assert.equal(view.dueCounts.all, 22, 'o progresso em memória mantém-se utilizável');

  // Exportar continua a funcionar sem armazenamento.
  const exported = c.exportData();
  assert.equal(exported.payload.attempts.length, 2);

  // Um novo arranque sem armazenamento começa vazio, mas continua utilizável.
  const fresh = make();
  assert.equal(fresh.getView().warning, WARNING_READ);
  assert.equal(fresh.getView().dueCount, 24);
});

test('falha de gravação a meio: avisa, mantém o estado em memória e recupera quando o armazenamento volta', () => {
  const backend = memoryBackend();
  let failWrites = false;
  let failReads = false;
  const flaky = {
    getItem(key) {
      if (failReads) throw new Error('leitura bloqueada');
      return backend.getItem(key);
    },
    setItem(key, value) {
      if (failWrites) {
        const error = new Error('QuotaExceededError: sem espaço');
        error.name = 'QuotaExceededError';
        throw error;
      }
      backend.setItem(key, value);
    },
    removeItem(key) {
      backend.removeItem(key);
    },
  };
  const { make, clock } = setup({ backend: flaky });
  const c = make();
  c.setDirection('en-pt');
  assert.equal(c.getView().warning, null);
  c.start();
  assert.equal(c.getView().warning, null);
  const persistedAfterStart = backend.map.get(STORAGE_KEY);
  assert.ok(persistedAfterStart);

  failWrites = true;
  c.typeDraft('banco');
  assert.equal(c.getView().warning, WARNING_SAVE);
  assert.equal(c.getView().draft, 'banco');
  const submitted = c.submitAnswer('banco');
  assert.equal(submitted.applied, true);
  assert.equal(submitted.saved, false);
  assert.equal(c.getView().warning, WARNING_SAVE);
  assert.equal(JSON.parse(backend.map.get(STORAGE_KEY)).attempts.length, 0, 'nada foi gravado durante a falha');
  assert.equal(c.getView().session.answered, 1);

  failWrites = false;
  const moved = c.next();
  assert.equal(moved.advanced, true);
  assert.equal(moved.saved, true);
  assert.equal(c.getView().warning, null, 'o aviso desaparece depois de voltar a guardar');
  const saved = JSON.parse(backend.map.get(STORAGE_KEY));
  assert.equal(saved.attempts.length, 1, 'a gravação seguinte inclui a tentativa que falhou antes');
  assert.equal(saved.session.current.key, 'bank-river:en-pt');
  assert.equal(saved.session.draft, '');

  // Simula uma falha de leitura num arranque novo.
  failReads = true;
  const blocked = make();
  assert.equal(blocked.getView().warning, WARNING_READ);
  assert.equal(blocked.getView().dueCount, 24);
  failReads = false;
  clock.t += 1000;
});

test('dados guardados corrompidos ou de versão desconhecida: arranca vazio, avisa e não lança', () => {
  for (const raw of [
    '{isto não é json',
    'null',
    '[]',
    JSON.stringify({ stateVersion: 2, attempts: [], session: null, preferences: { direction: 'all' } }),
    JSON.stringify({ stateVersion: 1, attempts: [{ id: 'x' }], session: null, preferences: { direction: 'all' } }),
    JSON.stringify({
      stateVersion: 1,
      attempts: [],
      session: {
        id: 's',
        direction: 'all',
        startedAt: '2026-12-21T10:00:00.000Z',
        seenKeys: [],
        current: { key: 'falta:en-pt', attemptId: 'a', shownAt: '2026-12-21T10:00:00.000Z' },
        draft: '',
        answeredAttemptIds: [],
      },
      preferences: { direction: 'all' },
    }),
  ]) {
    const backend = memoryBackend();
    backend.setItem(STORAGE_KEY, raw);
    const { make } = setup({ backend });
    const c = make();
    const view = c.getView();
    assert.equal(view.screen, 'home');
    assert.equal(view.warning, WARNING_CORRUPT, `devia avisar para: ${raw.slice(0, 40)}`);
    assert.equal(view.dueCount, 24);
    // Continua utilizável.
    assert.equal(c.start().ok, true);
    assert.equal(c.getView().screen, 'question');
  }
});

/* ---------------------------------------------------------------- exportar / importar */

test('exportar e importar na interface: conflito fica com a tentativa mais recente de cada cartão', () => {
  const backup = backupWith(
    [
      { key: 'match-fire:pt-en', response: 'match', at: T0 + 300_000, id: 'b-x-certo' },
      { key: 'light-weight:pt-en', response: 'errado', at: T0 - 300_000, id: 'b-y-errado' },
    ],
    T0 + 400_000,
  ).json;

  // Estado local: X errado às 10:00 (mais antigo); Y certo às 10:01 (mais recente).
  const { ctrl, backend, clock } = controllerWithState(
    [
      { key: 'match-fire:pt-en', response: 'partida', at: T0, id: 'a-x-errado' },
      { key: 'light-weight:pt-en', response: 'light', at: T0 + 60_000, id: 'a-y-certo' },
    ],
    { t: T0 + 500_000 },
  );
  // Sessão local em curso, com rascunho: não pode ser alterada pela importação.
  ctrl.setDirection('en-pt');
  assert.equal(ctrl.start().started, true);
  const questionKey = ctrl.getView().question.key;
  ctrl.typeDraft('rascunho local');

  const first = ctrl.importData(backup);
  assert.equal(first.ok, true);
  assert.equal(first.added, 2);
  assert.equal(first.duplicates, 0);
  assert.equal(first.saved, true);
  assert.equal(first.state.attempts.length, 4);

  const view = ctrl.getView();
  assert.equal(view.screen, 'question', 'a pergunta em curso mantém-se');
  assert.equal(view.question.key, questionKey);
  assert.equal(view.draft, 'rascunho local');
  assert.equal(view.warning, null);

  assert.equal(ctrl.state.progress['match-fire:pt-en'].lastAttemptId, 'b-x-certo');
  assert.equal(ctrl.state.progress['match-fire:pt-en'].step, 1);
  assert.equal(ctrl.state.progress['light-weight:pt-en'].lastAttemptId, 'a-y-certo');
  assert.equal(ctrl.state.progress['light-weight:pt-en'].step, 1);

  // Importar outra vez o mesmo ficheiro não duplica.
  const second = ctrl.importData(backup);
  assert.equal(second.ok, true);
  assert.equal(second.added, 0);
  assert.equal(second.duplicates, 2);
  assert.equal(ctrl.state.attempts.length, 4);
  assert.equal(JSON.parse(backend.map.get(STORAGE_KEY)).attempts.length, 4);

  // A tentativa local mais recente em "light-weight" impede que o cartão errado de B conte.
  assert.equal(ctrl.state.progress['light-weight:pt-en'].lastResult, 'correct');
  clock.t += 1000;
});

test('JSON inválido na interface: recusa, explica e não apaga o estado ativo nem o armazenamento', () => {
  const { ctrl, backend } = controllerWithState([
    { key: 'bank-institution:en-pt', response: 'banco', at: T0, id: 'keep-1' },
  ]);
  const beforeStorage = backend.map.get(STORAGE_KEY);
  const beforeState = ctrl.state;

  for (const bad of ['{', 'null', '{"format":"fluentia-world.review","formatVersion":99,"attempts":[]}']) {
    const result = ctrl.importData(bad);
    assert.equal(result.ok, false);
    assert.ok(result.errors.length > 0);
    assert.equal(result.state, beforeState);
    assert.equal(ctrl.state, beforeState);
    assert.equal(backend.map.get(STORAGE_KEY), beforeStorage);
  }
  assert.equal(ctrl.getView().dueCount, 23);
  assert.equal(ctrl.state.attempts.length, 1);
});

test('importar um backup que contém a tentativa da pergunta em curso mostra o feedback sem contar duas vezes', () => {
  const { make, clock } = setup();
  const ctrl = make();
  // Cria a sessão e descobre o attemptId da pergunta em curso.
  ctrl.setDirection('en-pt');
  ctrl.start();
  const question = ctrl.getView().question;
  ctrl.typeDraft('banco');
  const session = ctrl.state.session;
  const card = deck.byKey.get(question.key);
  const attempt = makeAttempt(ctrl.state, card, 'banco', { now: clock.t + 1000, attemptId: session.current.attemptId });
  const other = makeAttempt(ctrl.state, deck.byKey.get('bark-dog:en-pt'), 'ladrar', { now: clock.t + 2000, attemptId: 'outro-dispositivo' });
  let remoteState = applyAttempt(createEmptyState(), other).state;
  remoteState = applyAttempt(remoteState, attempt).state;
  const remoteJson = JSON.stringify({
    format: 'fluentia-world.review',
    formatVersion: 1,
    exportedAt: new Date(clock.t + 3000).toISOString(),
    attempts: remoteState.attempts,
  });

  const imported = ctrl.importData(remoteJson);
  assert.equal(imported.ok, true);
  assert.equal(imported.added, 2);
  const view = ctrl.getView();
  assert.equal(view.screen, 'feedback');
  assert.equal(view.feedback.correct, true);
  assert.equal(view.session.answered, 1);
  assert.equal(ctrl.state.attempts.length, 2);
  // Submeter de novo não duplica.
  ctrl.submitAnswer('banco');
  assert.equal(ctrl.state.attempts.length, 2);
  // O cartão da outra tentativa importada continua independente.
  assert.equal(ctrl.state.progress['bark-dog:en-pt'].step, 1);
});
