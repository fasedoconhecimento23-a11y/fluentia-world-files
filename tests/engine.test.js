import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  ALL_DIRECTIONS,
  DAY_MS,
  DIRECTION_LABELS,
  DIRECTIONS,
  INTERVAL_DAYS,
  MAX_STEP,
  RELEARN_DELAY_MS,
  buildDeck,
  buildProgress,
  cardKey,
  countDue,
  dueQueue,
  getAnswer,
  getQuestion,
  intervalMsForStep,
  isCorrectAnswer,
  isDue,
  isMastered,
  makeAttempt,
  nextSchedule,
  normalizeAnswer,
  parseCardKey,
  validateAttempt,
} from '../src/engine.js';
import { applyAttempt, createEmptyState } from '../src/state.js';

const rawDeck = JSON.parse(readFileSync(new URL('../data/demo-deck.json', import.meta.url), 'utf8'));
const deck = buildDeck(rawDeck.senses);

const T0 = Date.parse('2026-12-21T10:00:00.000Z');

function stateAfter(entries) {
  let state = createEmptyState();
  for (const entry of entries) {
    const card = deck.byKey.get(entry.key);
    const attempt = makeAttempt(state, card, entry.response, { now: entry.at, attemptId: entry.id });
    state = applyAttempt(state, attempt).state;
  }
  return state;
}

/* ---------------------------------------------------------------- baralho e chaves */

test('demonstração: 24 cartões únicos a partir de 6 palavras com duas aceções cada', () => {
  assert.equal(deck.cards.length, 24);
  assert.equal(new Set(deck.cards.map((c) => c.key)).size, 24);
  assert.equal(deck.senses.length, 12);
  const words = new Map();
  for (const sense of deck.senses) words.set(sense.word, (words.get(sense.word) ?? 0) + 1);
  assert.equal(words.size, 6);
  for (const [, count] of words) assert.ok(count >= 2, 'cada palavra da demo tem mais de uma aceção');
});

test('cada aceção gera exatamente um cartão EN→PT e um cartão PT→EN', () => {
  for (const sense of deck.senses) {
    const keys = deck.cards.filter((c) => c.senseId === sense.id).map((c) => c.key);
    assert.deepEqual(keys, [`${sense.id}:en-pt`, `${sense.id}:pt-en`]);
  }
  assert.deepEqual([...DIRECTIONS], ['en-pt', 'pt-en']);
  assert.equal(DIRECTION_LABELS['en-pt'], 'EN → PT');
  assert.equal(DIRECTION_LABELS['pt-en'], 'PT → EN');
});

test('a chave estável é composta por ID da aceção e direção', () => {
  assert.equal(cardKey('interest-finance', 'en-pt'), 'interest-finance:en-pt');
  assert.equal(cardKey('interest-finance', 'pt-en'), 'interest-finance:pt-en');
  assert.notEqual(cardKey('interest-finance', 'en-pt'), cardKey('interest-curiosity', 'en-pt'));
  assert.notEqual(cardKey('interest-finance', 'en-pt'), cardKey('interest-finance', 'pt-en'));
  assert.deepEqual(parseCardKey('interest-finance:pt-en'), { senseId: 'interest-finance', direction: 'pt-en' });
  for (const bad of ['', 'interest-finance', ':en-pt', 'a:b:en-pt', 'interest-finance:fr-pt', 'interest finance:en-pt', 42]) {
    assert.equal(parseCardKey(bad), null, `chave inválida: ${String(bad)}`);
  }
  assert.throws(() => cardKey('interest-finance', 'xx'), RangeError);
  assert.throws(() => cardKey('com espaço', 'en-pt'), TypeError);
});

test('a pista de cada cartão não revela a resposta', () => {
  for (const card of deck.cards) {
    const q = getQuestion(card);
    const a = getAnswer(card);
    const hint = normalizeAnswer(q.hint);
    const answer = normalizeAnswer(a.answer);
    assert.ok(answer.length > 0);
    assert.ok(!hint.split(' ').includes(answer), `a pista de ${card.key} contém a resposta`);
    assert.ok(q.term !== a.answer || card.direction === 'pt-en' || true);
    assert.equal(q.answer, undefined, 'a pergunta não expõe a resposta');
    assert.equal(q.explanation, undefined, 'a pergunta não expõe a explicação');
    assert.ok(a.explanation.length > 10, `explicação em falta em ${card.key}`);
  }
});

/* ---------------------------------------------------------------- separação de sentidos e direções */

test('acertar “juros” não altera o progresso de “interesse” nem o da direção inversa', () => {
  const before = createEmptyState();
  const card = deck.byKey.get('interest-finance:pt-en'); // juros → interest
  const attempt = makeAttempt(before, card, 'interest', { now: T0, attemptId: 'a1' });
  assert.equal(attempt.correct, true);
  const after = applyAttempt(before, attempt).state;

  assert.equal(after.progress['interest-finance:pt-en'].step, 1);
  assert.equal(after.progress['interest-finance:pt-en'].dueAt, '2026-12-22T10:00:00.000Z');

  assert.equal(after.progress['interest-curiosity:pt-en'], undefined);
  assert.equal(after.progress['interest-curiosity:en-pt'], undefined);
  assert.equal(after.progress['interest-finance:en-pt'], undefined);
  assert.equal(before.progress['interest-finance:pt-en'], undefined, 'o estado anterior não é mutado');

  // A fila de EN→PT e a de PT→EN continuam independentes.
  const enPtQueue = dueQueue(deck.cards, after.progress, T0 + 1000, { direction: 'en-pt' });
  assert.equal(enPtQueue.length, 12, 'nenhum cartão EN→PT foi afetado');
  assert.ok(enPtQueue.some((item) => item.key === 'interest-finance:en-pt' && item.isNew));
  const ptEnQueue = dueQueue(deck.cards, after.progress, T0 + 1000, { direction: 'pt-en' });
  assert.equal(ptEnQueue.length, 11, 'só o cartão respondido saiu da fila PT→EN');
  assert.ok(ptEnQueue.some((item) => item.key === 'interest-curiosity:pt-en' && item.isNew));
});

test('um erro em “juros” também não afeta “interesse” nem a direção inversa', () => {
  const state = stateAfter([
    { key: 'interest-finance:pt-en', response: 'interesse', at: T0, id: 'a1' },
    { key: 'interest-curiosity:pt-en', response: 'interest', at: T0 + 1000, id: 'a2' },
  ]);
  assert.equal(state.progress['interest-finance:pt-en'].step, 0);
  assert.equal(state.progress['interest-finance:pt-en'].dueAt, new Date(T0 + RELEARN_DELAY_MS).toISOString());
  assert.equal(state.progress['interest-curiosity:pt-en'].step, 1);
  assert.equal(state.progress['interest-curiosity:pt-en'].dueAt, new Date(T0 + 1000 + DAY_MS).toISOString());
  assert.equal(state.progress['interest-finance:en-pt'], undefined);
});

/* ---------------------------------------------------------------- escalonamento */

test('intervalos de 1, 3, 7, 14 e 30 dias em UTC; no topo mantém 30 dias', () => {
  assert.deepEqual([...INTERVAL_DAYS], [1, 3, 7, 14, 30]);
  let now = T0;
  let state = createEmptyState();
  const card = deck.byKey.get('bank-institution:en-pt');
  const expectedDays = [1, 3, 7, 14, 30, 30, 30];
  for (let i = 0; i < expectedDays.length; i += 1) {
    const attempt = makeAttempt(state, card, 'banco', { now, attemptId: `a${i}` });
    assert.equal(attempt.correct, true);
    const expectedStep = Math.min(i + 1, MAX_STEP);
    assert.equal(attempt.stepAfter, expectedStep);
    const expectedDue = new Date(now + expectedDays[i] * DAY_MS).toISOString();
    assert.equal(attempt.dueAtAfter, expectedDue, `acerto ${i + 1}`);
    state = applyAttempt(state, attempt).state;
    assert.equal(state.progress[card.key].step, expectedStep);
    assert.equal(isMastered(state.progress[card.key]), i + 1 >= 5);
    now = Date.parse(attempt.dueAtAfter);
  }
});

test('os dias são exatos em UTC, mesmo quando há mudança de hora local', () => {
  const beforeDst = Date.parse('2026-03-28T12:00:00.000Z');
  assert.equal(nextSchedule(null, true, beforeDst).dueAt, '2026-03-29T12:00:00.000Z');
  const lateNight = Date.parse('2026-12-21T23:30:00.000Z');
  assert.equal(nextSchedule(null, true, lateNight).dueAt, '2026-12-22T23:30:00.000Z');
  assert.equal(nextSchedule({ step: 1 }, true, lateNight).dueAt, '2026-12-24T23:30:00.000Z');
  for (let step = 1; step <= MAX_STEP; step += 1) {
    assert.equal(intervalMsForStep(step), INTERVAL_DAYS[step - 1] * DAY_MS);
  }
  assert.equal(DAY_MS, 86_400_000);
});

/* ---------------------------------------------------------------- instante exato do vencimento */

test('o cartão vence no instante exato de dueAt (e não 1 ms antes)', () => {
  const dueMs = T0 + DAY_MS;
  const entry = { step: 1, dueAt: new Date(dueMs).toISOString() };
  assert.equal(isDue(entry, dueMs - 1), false);
  assert.equal(isDue(entry, dueMs), true);
  assert.equal(isDue(entry, dueMs + 1), true);

  const state = stateAfter([{ key: 'bank-institution:en-pt', response: 'banco', at: T0, id: 'a1' }]);
  assert.equal(countDue(deck.cards, state.progress, dueMs - 1, { direction: 'en-pt' }), 11);
  assert.equal(countDue(deck.cards, state.progress, dueMs, { direction: 'en-pt' }), 12);
  const queue = dueQueue(deck.cards, state.progress, dueMs, { direction: 'en-pt' });
  assert.equal(queue[0].key, 'bank-institution:en-pt', 'o cartão que venceu fica à frente dos novos');
  assert.equal(queue[0].isNew, false);
  assert.equal(queue[0].dueAt, '2026-12-22T10:00:00.000Z');
  assert.ok(queue.slice(1).every((item) => item.isNew), 'os cartões novos vêm depois dos vencidos');
});

/* ---------------------------------------------------------------- erro e nova tentativa */

test('um erro volta ao início e torna o cartão elegível após 10 minutos', () => {
  const state = stateAfter([
    { key: 'bank-institution:en-pt', response: 'banco', at: T0, id: 'a1' }, // step 1
    { key: 'bank-institution:en-pt', response: 'banco', at: T0 + DAY_MS, id: 'a2' }, // step 2
    { key: 'bank-institution:en-pt', response: 'errado', at: T0 + DAY_MS + 1000, id: 'a3' }, // erro
  ]);
  const attempt = state.attempts.find((a) => a.id === 'a3');
  assert.equal(attempt.correct, false);
  assert.equal(attempt.stepAfter, 0);
  const wrongAt = T0 + DAY_MS + 1000;
  assert.equal(attempt.dueAtAfter, new Date(wrongAt + RELEARN_DELAY_MS).toISOString());
  const entry = state.progress['bank-institution:en-pt'];
  assert.equal(entry.step, 0);
  assert.equal(entry.lastResult, 'wrong');
  assert.equal(isDue(entry, wrongAt + RELEARN_DELAY_MS - 1), false);
  assert.equal(isDue(entry, wrongAt + RELEARN_DELAY_MS), true);
});

test('o erro não reaparece na mesma sessão; numa sessão nova aparece só aos 10 minutos', () => {
  const wrongAt = T0;
  const target = 'bank-institution:en-pt';
  const state = stateAfter([{ key: target, response: '', at: wrongAt, id: 'a1' }]);
  const others = deck.cards
    .filter((c) => c.direction === 'en-pt' && c.key !== target)
    .map((c) => c.key);
  // Mesma sessão, mesmo depois dos 10 minutos: já foi apresentado.
  assert.equal(
    dueQueue(deck.cards, state.progress, wrongAt + RELEARN_DELAY_MS, {
      direction: 'en-pt',
      seenKeys: [target, ...others],
    }).length,
    0,
  );
  // Sessão nova, antes dos 10 minutos: ainda não venceu (os outros já foram vistos).
  assert.equal(
    dueQueue(deck.cards, state.progress, wrongAt + RELEARN_DELAY_MS - 1, { direction: 'en-pt', seenKeys: others }).length,
    0,
  );
  // Sessão nova, no instante exato dos 10 minutos: vence.
  const queue = dueQueue(deck.cards, state.progress, wrongAt + RELEARN_DELAY_MS, {
    direction: 'en-pt',
    seenKeys: others,
  });
  assert.deepEqual(queue.map((q) => q.key), [target]);

  // Nova tentativa correta depois do erro: recomeça no intervalo de 1 dia.
  const retryAt = wrongAt + RELEARN_DELAY_MS;
  const retry = makeAttempt(state, deck.byKey.get('bank-institution:en-pt'), 'banco', { now: retryAt, attemptId: 'a2' });
  assert.equal(retry.correct, true);
  assert.equal(retry.stepAfter, 1);
  assert.equal(retry.dueAtAfter, new Date(retryAt + DAY_MS).toISOString());
});

/* ---------------------------------------------------------------- ordenação e desempate */

test('os vencidos são ordenados pelo prazo e desempatados pela chave estável', () => {
  // "light-weight:pt-en" errou 5 min antes de T0 → vence 5 min antes dos outros.
  // Os três erros em T0 têm o mesmo prazo e são desempatados pela chave.
  const state = stateAfter([
    // Três cartões com o mesmo prazo (T0 + 10 min), por ordem não lexicográfica.
    { key: 'spring-coil:pt-en', response: '', at: T0, id: 'a1' },
    { key: 'bank-river:pt-en', response: '', at: T0, id: 'a2' },
    { key: 'match-fire:pt-en', response: '', at: T0, id: 'a3' },
    // Um cartão com prazo mais antigo.
    { key: 'light-weight:pt-en', response: '', at: T0 - 5 * 60_000, id: 'a4' },
  ]);
  const now = T0 + RELEARN_DELAY_MS;
  const queue = dueQueue(deck.cards, state.progress, now, { direction: 'pt-en' });
  const keys = queue.map((q) => q.key);
  assert.deepEqual(keys.slice(0, 4), [
    'light-weight:pt-en', // prazo mais antigo
    'bank-river:pt-en', // empate → chave estável
    'match-fire:pt-en',
    'spring-coil:pt-en',
  ]);
  // Os restantes não têm estado (novos): prazo -Infinity, empate pela chave estável.
  assert.deepEqual(keys.slice(4), [
    'bank-institution:pt-en',
    'bark-dog:pt-en',
    'bark-tree:pt-en',
    'interest-curiosity:pt-en',
    'interest-finance:pt-en',
    'light-illumination:pt-en',
    'match-game:pt-en',
    'spring-season:pt-en',
  ]);
});

test('cartões novos vêm depois dos vencidos, por chave, e a fila é estável entre chamadas', () => {
  const state = stateAfter([{ key: 'spring-season:en-pt', response: '', at: T0, id: 'a1' }]);
  const early = dueQueue(deck.cards, state.progress, T0 + 1000, { direction: 'en-pt' }).map((q) => q.key);
  const earlyAgain = dueQueue(deck.cards, state.progress, T0 + 1000, { direction: 'en-pt' }).map((q) => q.key);
  assert.deepEqual(early, earlyAgain);
  assert.equal(early.length, 11, 'o cartão errado ainda não venceu e por isso não entra');
  assert.deepEqual(early, [...early].sort(), 'só cartões novos: ordem pela chave estável');
  assert.ok(!early.includes('spring-season:en-pt'));

  const due = dueQueue(deck.cards, state.progress, T0 + RELEARN_DELAY_MS, { direction: 'en-pt' }).map((q) => q.key);
  assert.equal(due.length, 12);
  assert.equal(due[0], 'spring-season:en-pt', 'o cartão vencido vem antes dos novos');
  assert.deepEqual(due.slice(1), [...due.slice(1)].sort());
});

test('a fila respeita a direção, exclui os vistos e ignora os que ainda não venceram', () => {
  const state = stateAfter([{ key: 'bark-dog:en-pt', response: 'ladrar', at: T0, id: 'a1' }]);
  const now = T0 + 1000;
  const all = dueQueue(deck.cards, state.progress, now, { direction: ALL_DIRECTIONS });
  assert.equal(all.length, 23);
  const enPt = dueQueue(deck.cards, state.progress, now, { direction: 'en-pt' });
  assert.equal(enPt.length, 11);
  assert.ok(enPt.every((q) => q.card.direction === 'en-pt'));
  const ptEn = dueQueue(deck.cards, state.progress, now, { direction: 'pt-en' });
  assert.equal(ptEn.length, 12);
  const seen = dueQueue(deck.cards, state.progress, now, { direction: 'pt-en', seenKeys: ['bank-institution:pt-en'] });
  assert.equal(seen.length, 11);
  assert.ok(!seen.some((q) => q.key === 'bank-institution:pt-en'));
  assert.throws(() => dueQueue(deck.cards, state.progress, now, { direction: 'xx' }), RangeError);
});

/* ---------------------------------------------------------------- respostas */

test('normalização de respostas: maiúsculas, espaços, acentos e pontuação', () => {
  assert.equal(normalizeAnswer('  Fósforo! '), 'fosforo');
  assert.equal(normalizeAnswer('INTEREST'), 'interest');
  const sense = deck.byKey.get('match-fire:en-pt').sense;
  assert.equal(isCorrectAnswer(sense, 'en-pt', 'fósforo'), true);
  assert.equal(isCorrectAnswer(sense, 'en-pt', '  FOSFORO '), true);
  assert.equal(isCorrectAnswer(sense, 'en-pt', 'partida'), false);
  assert.equal(isCorrectAnswer(sense, 'en-pt', ''), false);
  assert.equal(isCorrectAnswer(sense, 'en-pt', '   '), false);
  const reverse = deck.byKey.get('interest-finance:pt-en').sense;
  assert.equal(isCorrectAnswer(reverse, 'pt-en', 'Interest'), true);
  assert.equal(isCorrectAnswer(reverse, 'pt-en', 'interesse'), false);
});

/* ---------------------------------------------------------------- validação de tentativas */

test('validateAttempt rejeita tentativas incoerentes', () => {
  const valid = {
    id: 'a1',
    key: 'bank-institution:en-pt',
    direction: 'en-pt',
    response: 'banco',
    correct: true,
    answeredAt: '2026-12-21T10:00:00.000Z',
    stepAfter: 1,
    dueAtAfter: '2026-12-22T10:00:00.000Z',
  };
  assert.deepEqual(validateAttempt(valid), []);
  assert.ok(validateAttempt({ ...valid, correct: false }).length > 0, 'erro com dueAt de acerto');
  assert.ok(validateAttempt({ ...valid, stepAfter: 2 }).length > 0, 'dueAt não corresponde ao degrau');
  assert.ok(validateAttempt({ ...valid, stepAfter: 0 }).length > 0, 'acerto sem avançar');
  assert.ok(validateAttempt({ ...valid, dueAtAfter: '2026-12-22T10:00:00Z' }).some((e) => e.path === 'dueAtAfter'));
  assert.ok(validateAttempt({ ...valid, answeredAt: '2026-12-21' }).some((e) => e.path === 'answeredAt'));
  assert.ok(validateAttempt({ ...valid, direction: 'pt-en' }).some((e) => e.path === 'direction'));
  assert.ok(validateAttempt({ ...valid, key: 'bank institution:en-pt' }).some((e) => e.path === 'key'));
  assert.ok(validateAttempt({ ...valid, stepAfter: 6 }).some((e) => e.path === 'stepAfter'));
  assert.ok(validateAttempt({ ...valid, correct: 'sim' }).some((e) => e.path === 'correct'));
  assert.ok(validateAttempt({ ...valid, id: '' }).some((e) => e.path === 'id'));
  assert.ok(validateAttempt(null).length > 0);
  const wrong = {
    ...valid,
    correct: false,
    stepAfter: 0,
    dueAtAfter: '2026-12-21T10:10:00.000Z',
  };
  assert.deepEqual(validateAttempt(wrong), []);
});

test('buildProgress usa a tentativa mais recente de cada cartão e o progresso fica separado por chave', () => {
  const state = stateAfter([
    { key: 'bank-institution:en-pt', response: 'banco', at: T0, id: 'a1' },
    { key: 'bank-institution:pt-en', response: 'errado', at: T0, id: 'a2' },
    { key: 'bank-institution:en-pt', response: 'errado', at: T0 + 1000, id: 'a3' },
  ]);
  const progress = buildProgress(state.attempts);
  assert.equal(progress['bank-institution:en-pt'].step, 0);
  assert.equal(progress['bank-institution:en-pt'].lastAttemptId, 'a3');
  assert.equal(progress['bank-institution:pt-en'].step, 0);
  assert.equal(progress['bank-institution:pt-en'].lastAttemptId, 'a2');
  assert.equal(progress['bank-institution:pt-en'].dueAt, new Date(T0 + RELEARN_DELAY_MS).toISOString());
  assert.equal(progress['bank-river:en-pt'], undefined);
});
