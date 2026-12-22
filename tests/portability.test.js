import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { buildDeck, makeAttempt } from '../src/engine.js';
import { applyAttempt, createEmptyState } from '../src/state.js';
import {
  EXPORT_FORMAT,
  EXPORT_FORMAT_VERSION,
  createExportFile,
  exportState,
  importAttempts,
  mergeAttempts,
  parseImport,
  validateExportPayload,
} from '../src/portability.js';

const rawDeck = JSON.parse(readFileSync(new URL('../data/demo-deck.json', import.meta.url), 'utf8'));
const deck = buildDeck(rawDeck.senses);
const T0 = Date.parse('2026-12-21T10:00:00.000Z');

let sequence = 0;

function stateWith(entries) {
  let state = createEmptyState();
  for (const entry of entries) {
    const card = deck.byKey.get(entry.key);
    const attempt = makeAttempt(state, card, entry.response, {
      now: entry.at,
      attemptId: entry.id ?? `auto-${++sequence}`,
    });
    state = applyAttempt(state, attempt).state;
  }
  return state;
}

function codes(result) {
  return result.errors.map((e) => e.code);
}

/* ---------------------------------------------------------------- exportação */

test('exportar produz JSON com formato e versão', () => {
  const state = stateWith([{ key: 'interest-finance:pt-en', response: 'interest', at: T0, id: 'e1' }]);
  const file = createExportFile(state, { now: T0 });
  assert.equal(file.filename, 'fluentia-world-progresso-20261221T100000Z.json');
  const parsed = JSON.parse(file.json);
  assert.equal(parsed.format, EXPORT_FORMAT);
  assert.equal(parsed.formatVersion, EXPORT_FORMAT_VERSION);
  assert.equal(parsed.formatVersion, 1);
  assert.equal(parsed.exportedAt, '2026-12-21T10:00:00.000Z');
  assert.equal(parsed.attempts.length, 1);
  assert.deepEqual(parsed.attempts[0], {
    id: 'e1',
    key: 'interest-finance:pt-en',
    direction: 'pt-en',
    response: 'interest',
    correct: true,
    answeredAt: '2026-12-21T10:00:00.000Z',
    stepAfter: 1,
    dueAtAfter: '2026-12-22T10:00:00.000Z',
  });
  assert.equal(parsed.session, undefined, 'sessão e rascunho locais não são exportados');
  assert.equal(parsed.progress, undefined);
});

test('ida e volta: exportar e importar num estado vazio reproduz tentativas e progresso', () => {
  const state = stateWith([
    { key: 'interest-finance:pt-en', response: 'interest', at: T0, id: 'r1' },
    { key: 'interest-curiosity:pt-en', response: 'juros', at: T0 + 1000, id: 'r2' },
    { key: 'interest-finance:pt-en', response: 'interest', at: T0 + 2000, id: 'r3' },
  ]);
  const json = createExportFile(state, { now: T0 + 3000 }).json;
  const result = importAttempts(createEmptyState(), json);
  assert.equal(result.ok, true);
  assert.equal(result.added, 3);
  assert.equal(result.duplicates, 0);
  assert.deepEqual(result.state.attempts, state.attempts);
  assert.deepEqual(result.state.progress, state.progress);
  assert.equal(result.state.progress['interest-finance:pt-en'].step, 2);
  assert.equal(result.state.progress['interest-curiosity:pt-en'].step, 0);
});

/* ---------------------------------------------------------------- JSON inválido */

test('JSON inválido ou mal formado é rejeitado sem alterar o estado ativo', () => {
  const active = stateWith([{ key: 'bank-institution:en-pt', response: 'banco', at: T0, id: 'base-1' }]);
  const activeJson = JSON.stringify(active);
  const badInputs = [
    '',
    '{',
    'não é json',
    'null',
    '[]',
    '"texto"',
    '42',
    '{}',
    JSON.stringify({ format: 'outro', formatVersion: 1, exportedAt: '2026-12-21T10:00:00.000Z', attempts: [] }),
    JSON.stringify({ format: EXPORT_FORMAT, exportedAt: '2026-12-21T10:00:00.000Z', attempts: [] }),
    JSON.stringify({ format: EXPORT_FORMAT, formatVersion: '1', exportedAt: '2026-12-21T10:00:00.000Z', attempts: [] }),
    JSON.stringify({ format: EXPORT_FORMAT, formatVersion: 2, exportedAt: '2026-12-21T10:00:00.000Z', attempts: [] }),
    JSON.stringify({ format: EXPORT_FORMAT, formatVersion: 0, exportedAt: '2026-12-21T10:00:00.000Z', attempts: [] }),
    JSON.stringify({ format: EXPORT_FORMAT, formatVersion: 1, exportedAt: '2026-12-21T10:00:00.000Z' }),
    JSON.stringify({ format: EXPORT_FORMAT, formatVersion: 1, exportedAt: '2026-12-21T10:00:00.000Z', attempts: {} }),
    JSON.stringify({ format: EXPORT_FORMAT, formatVersion: 1, exportedAt: 'data má', attempts: [] }),
  ];
  for (const input of badInputs) {
    const result = importAttempts(active, input);
    assert.equal(result.ok, false, `devia rejeitar: ${input.slice(0, 60)}`);
    assert.equal(result.state, active, 'o estado ativo fica intacto');
    assert.ok(result.errors.length > 0);
  }
  assert.equal(JSON.stringify(active), activeJson);
});

test('versão desconhecida tem um erro próprio e não apaga o estado', () => {
  const active = stateWith([{ key: 'bank-institution:en-pt', response: 'banco', at: T0, id: 'base-1' }]);
  const future = exportState(active, { now: T0 + 1000 });
  future.formatVersion = 99;
  const result = importAttempts(active, JSON.stringify(future));
  assert.equal(result.ok, false);
  assert.deepEqual(codes(result), ['UNSUPPORTED_VERSION']);
  assert.equal(result.state, active);
  const missing = { ...future };
  delete missing.formatVersion;
  assert.deepEqual(codes(importAttempts(active, JSON.stringify(missing))), ['MISSING_VERSION']);
});

test('a validação é feita no ficheiro inteiro: uma tentativa inválida no fim rejeita tudo', () => {
  const active = stateWith([{ key: 'bank-institution:en-pt', response: 'banco', at: T0, id: 'base-1' }]);
  const good = exportState(
    stateWith([
      { key: 'interest-finance:pt-en', response: 'interest', at: T0, id: 'g1' },
      { key: 'interest-curiosity:pt-en', response: 'interesse', at: T0 + 1000, id: 'g2' },
    ]),
    { now: T0 + 2000 },
  );
  good.attempts.push({
    id: 'mau',
    key: 'bark-dog:en-pt',
    direction: 'en-pt',
    response: 'ladrar',
    correct: true,
    answeredAt: '2026-12-21T10:00:00.000Z',
    stepAfter: 1,
    dueAtAfter: '2026-12-21T10:05:00.000Z', // devia ser +1 dia
  });
  const result = importAttempts(active, JSON.stringify(good));
  assert.equal(result.ok, false);
  assert.equal(result.state, active, 'nem as tentativas válidas anteriores foram aplicadas');
  assert.ok(result.errors.some((e) => e.code === 'INVALID_ATTEMPT' && e.path === 'attempts[2].dueAtAfter'));
});

test('validação cobre chaves, direções, datas, ids duplicados e tipos', () => {
  const base = {
    id: 'x1',
    key: 'bark-dog:en-pt',
    direction: 'en-pt',
    response: 'ladrar',
    correct: true,
    answeredAt: '2026-12-21T10:00:00.000Z',
    stepAfter: 1,
    dueAtAfter: '2026-12-22T10:00:00.000Z',
  };
  const wrap = (attempts, extra = {}) => ({
    format: EXPORT_FORMAT,
    formatVersion: 1,
    exportedAt: '2026-12-21T10:00:00.000Z',
    attempts,
    ...extra,
  });
  assert.equal(validateExportPayload(wrap([base])).ok, true);

  const cases = [
    [[{ ...base, key: 'sem-direcao' }], 'attempts[0].key'],
    [[{ ...base, direction: 'pt-en' }], 'attempts[0].direction'],
    [[{ ...base, answeredAt: '2026-12-21T10:00:00Z' }], 'attempts[0].answeredAt'],
    [[{ ...base, stepAfter: 5, dueAtAfter: '2026-12-22T10:00:00.000Z' }], 'attempts[0].dueAtAfter'],
    [[{ ...base, stepAfter: 6 }], 'attempts[0].stepAfter'],
    [[{ ...base, response: 123 }], 'attempts[0].response'],
    [[{ ...base, id: '' }], 'attempts[0].id'],
    [[base, { ...base }], 'attempts[1].id'],
    ['texto', 'attempts'],
    [null, 'attempts'],
  ];
  for (const [attempts, expectedPath] of cases) {
    const result = validateExportPayload(wrap(attempts));
    assert.equal(result.ok, false);
    assert.ok(
      result.errors.some((e) => e.path === expectedPath),
      `esperava erro em ${expectedPath}; obtive ${JSON.stringify(result.errors.map((e) => e.path))}`,
    );
  }
  const wrong = { ...base, correct: false, stepAfter: 2, dueAtAfter: '2026-12-21T10:10:00.000Z' };
  const wrongResult = validateExportPayload(wrap([wrong]));
  assert.equal(wrongResult.ok, false);
  assert.ok(wrongResult.errors.some((e) => e.path === 'attempts[0].stepAfter'));
});

/* ---------------------------------------------------------------- importar duas vezes */

test('importar o mesmo ficheiro duas vezes não duplica tentativas', () => {
  const backup = createExportFile(
    stateWith([
      { key: 'interest-finance:pt-en', response: 'interest', at: T0, id: 'b1' },
      { key: 'interest-finance:pt-en', response: 'interest', at: T0 + 1000, id: 'b2' },
      { key: 'spring-coil:en-pt', response: 'errado', at: T0 + 2000, id: 'b3' },
    ]),
    { now: T0 + 3000 },
  ).json;

  let active = createEmptyState();
  const first = importAttempts(active, backup);
  assert.equal(first.ok, true);
  assert.equal(first.added, 3);
  assert.equal(first.duplicates, 0);
  active = first.state;
  const snapshot = JSON.stringify(active.attempts);
  const progressSnapshot = JSON.stringify(active.progress);

  const second = importAttempts(active, backup);
  assert.equal(second.ok, true);
  assert.equal(second.added, 0);
  assert.equal(second.duplicates, 3);
  assert.equal(second.total, 3);
  assert.equal(second.state.attempts.length, 3);
  assert.equal(JSON.stringify(second.state.attempts), snapshot);
  assert.equal(JSON.stringify(second.state.progress), progressSnapshot);

  const third = importAttempts(second.state, backup);
  assert.equal(third.added, 0);
  assert.equal(third.state.attempts.length, 3);
});

test('dois restauros iguais em estados diferentes convergem para o mesmo resultado', () => {
  const shared = [
    { key: 'interest-finance:pt-en', response: 'interest', at: T0, id: 's1' },
    { key: 'bark-tree:en-pt', response: 'casca', at: T0 + 5000, id: 's2' },
  ];
  const backup = createExportFile(stateWith(shared), { now: T0 + 10_000 }).json;
  const deviceA = stateWith([{ key: 'match-game:en-pt', response: 'errado', at: T0 - 1000, id: 'a-only' }]);
  const deviceB = stateWith([{ key: 'light-weight:pt-en', response: 'light', at: T0 - 2000, id: 'b-only' }]);

  const restoredA = importAttempts(deviceA, backup).state;
  const restoredB = importAttempts(deviceB, backup).state;
  // Cada dispositivo mantém a sua tentativa exclusiva e recebe as duas do backup.
  assert.equal(restoredA.attempts.length, 3);
  assert.equal(restoredB.attempts.length, 3);
  assert.deepEqual(
    restoredA.attempts.filter((a) => a.id.startsWith('s')),
    restoredB.attempts.filter((a) => a.id.startsWith('s')),
  );
  // Um segundo restauro igual não muda nada em nenhum dos dois.
  assert.deepEqual(importAttempts(restoredA, backup).state.attempts, restoredA.attempts);
  assert.deepEqual(importAttempts(restoredB, backup).state.attempts, restoredB.attempts);
});

/* ---------------------------------------------------------------- conflitos */

test('em conflito, preserva a tentativa mais recente de cada cartão', () => {
  // Dispositivo A: X errado às 10:00; Y certo às 10:01.
  const deviceA = stateWith([
    { key: 'match-fire:pt-en', response: 'partida', at: T0, id: 'a-x-errado' },
    { key: 'light-weight:pt-en', response: 'light', at: T0 + 60_000, id: 'a-y-certo' },
  ]);
  // Dispositivo B: X certo às 10:05 (mais recente); Y errado às 09:55 (mais antigo).
  const deviceB = stateWith([
    { key: 'match-fire:pt-en', response: 'match', at: T0 + 300_000, id: 'b-x-certo' },
    { key: 'light-weight:pt-en', response: 'errado', at: T0 - 300_000, id: 'b-y-errado' },
  ]);
  const backupB = createExportFile(deviceB, { now: T0 + 400_000 }).json;
  const result = importAttempts(deviceA, backupB);
  assert.equal(result.ok, true);
  assert.equal(result.added, 2);
  assert.equal(result.state.attempts.length, 4, 'o histórico guarda as quatro tentativas');

  const x = result.state.progress['match-fire:pt-en'];
  assert.equal(x.lastAttemptId, 'b-x-certo', 'X fica com a tentativa mais recente (de B)');
  assert.equal(x.step, 1);
  assert.equal(x.dueAt, new Date(T0 + 300_000 + 86_400_000).toISOString());

  const y = result.state.progress['light-weight:pt-en'];
  assert.equal(y.lastAttemptId, 'a-y-certo', 'Y fica com a tentativa mais recente (de A)');
  assert.equal(y.step, 1);
  assert.equal(y.dueAt, new Date(T0 + 60_000 + 86_400_000).toISOString());

  // Importar o mesmo backup outra vez não muda nem duplica nada.
  const again = importAttempts(result.state, backupB);
  assert.equal(again.added, 0);
  assert.equal(again.state.attempts.length, 4);
  assert.deepEqual(again.state.progress, result.state.progress);
});

test('mergeAttempts mantém a tentativa local quando o id já existe', () => {
  const local = stateWith([{ key: 'bank-institution:en-pt', response: 'banco', at: T0, id: 'same-id' }]).attempts;
  const imported = [
    { ...local[0], response: 'outra', correct: false, stepAfter: 0, dueAtAfter: '2026-12-21T10:10:00.000Z' },
    { ...local[0], id: 'new-id', answeredAt: '2026-12-21T11:00:00.000Z', dueAtAfter: '2026-12-22T11:00:00.000Z' },
  ];
  const merged = mergeAttempts(local, imported);
  assert.equal(merged.added, 1);
  assert.equal(merged.duplicates, 1);
  assert.equal(merged.attempts.length, 2);
  assert.equal(merged.attempts.find((a) => a.id === 'same-id').response, 'banco');
});

test('ficheiros de exemplo em tests/fixtures: um válido com conflito, um de versão desconhecida', () => {
  const conflict = readFileSync(new URL('./fixtures/backup-com-conflito.json', import.meta.url), 'utf8');
  const parsed = parseImport(conflict);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.attempts.length, 2);
  assert.deepEqual(parsed.attempts.map((a) => a.key), ['bank-river:pt-en', 'interest-finance:en-pt']);

  const future = readFileSync(new URL('./fixtures/backup-versao-2.json', import.meta.url), 'utf8');
  const rejected = importAttempts(createEmptyState(), future);
  assert.equal(rejected.ok, false);
  assert.deepEqual(codes(rejected), ['UNSUPPORTED_VERSION']);
  assert.equal(rejected.state.attempts.length, 0);
});

test('parseImport nunca lança e devolve erros estruturados', () => {
  for (const input of [null, undefined, 123, '{', '[]']) {
    const result = parseImport(input);
    assert.equal(result.ok, false);
    assert.ok(Array.isArray(result.errors) && result.errors.length > 0);
    for (const error of result.errors) {
      assert.equal(typeof error.code, 'string');
      assert.equal(typeof error.message, 'string');
      assert.equal(typeof error.path, 'string');
    }
  }
});

test('a importação preserva a sessão e o rascunho locais', () => {
  const backupState = stateWith([{ key: 'bank-river:en-pt', response: 'margem', at: T0, id: 'imp-1' }]);
  const backup = createExportFile(backupState, { now: T0 }).json;
  const local = {
    ...createEmptyState(),
    session: {
      id: 'sessao-local',
      direction: 'en-pt',
      startedAt: '2026-12-21T10:00:00.000Z',
      seenKeys: ['bank-institution:en-pt'],
      current: { key: 'bank-institution:en-pt', attemptId: 'local-attempt', shownAt: '2026-12-21T10:00:00.000Z' },
      draft: 'ban',
      answeredAttemptIds: [],
    },
    preferences: { direction: 'en-pt' },
  };
  const result = importAttempts(local, backup);
  assert.equal(result.ok, true);
  assert.equal(result.state.attempts.length, 1);
  assert.equal(result.state.session.id, 'sessao-local');
  assert.equal(result.state.session.current.key, 'bank-institution:en-pt');
  assert.equal(result.state.session.draft, 'ban');
  assert.equal(result.state.preferences.direction, 'en-pt');
});
