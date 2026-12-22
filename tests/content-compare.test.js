import test from 'node:test';
import assert from 'node:assert/strict';

import { compareBatches } from '../src/content/compare.js';
import { validateBatch, DIRECTION_LABELS } from '../src/content/validator.js';
import { clone, loadDemo, loadBase, minimalBatch } from './helpers/content-fixtures.js';

function getQ(batch, id) {
  const q = batch.questions.find((item) => item.id === id);
  assert.ok(q, `cartão ${id} não encontrado`);
  return q;
}

function assertFindingsShape(findings) {
  for (const f of findings) {
    assert.ok(['bloqueio', 'aviso'].includes(f.severity));
    assert.ok(typeof f.cardId === 'string' && f.cardId.length > 0);
    assert.ok(typeof f.field === 'string' && f.field.length > 0);
    assert.ok(typeof f.reason === 'string' && f.reason.length > 10);
    assert.ok(Object.hasOwn(DIRECTION_LABELS, f.direction));
  }
}

/* ---------------------------------------------------------------- demonstração */

test('demo: comparação mostra 1 acrescentado, 1 alterado e 1 retirado, e destaca respostas e IDs', () => {
  const base = loadBase();
  const next = loadDemo();
  const result = compareBatches(base, next);

  assert.deepEqual(
    {
      added: result.summary.added,
      changed: result.summary.changed,
      removed: result.summary.removed,
      unchanged: result.summary.unchanged,
    },
    { added: 1, changed: 1, removed: 1, unchanged: 58 },
  );
  assert.equal(result.summary.baseCards, 60);
  assert.equal(result.summary.nextCards, 60);
  assert.equal(result.summary.renamedSuspects, 1);
  assert.equal(result.summary.acceptedAnswerChanges, 1);
  assert.equal(result.summary.blockers, 2);
  assert.equal(result.summary.warnings, 0);

  assert.deepEqual(result.added.map((c) => c.id), ['card-ticket-pass-en-pt']);
  assert.deepEqual(result.removed.map((c) => c.id), ['card-ticket-old-en-pt']);
  assert.equal(result.removed[0].replacedBy, 'card-ticket-pass-en-pt');
  assert.deepEqual(result.renamed, [
    { from: 'card-ticket-old-en-pt', to: 'card-ticket-pass-en-pt', senseId: 'ticket-pass', direction: 'en-pt' },
  ]);

  // Edição que muda a resposta sem mudar a pergunta.
  assert.equal(result.changed.length, 1);
  const changed = result.changed[0];
  assert.equal(changed.id, 'card-queue-line-en-pt');
  assert.equal(changed.direction, 'en-pt');
  assert.equal(changed.fields.length, 1);
  assert.equal(changed.fields[0].field, 'acceptedAnswers');
  assert.deepEqual(changed.fields[0].before, ['fila', 'bicha']);
  assert.deepEqual(changed.fields[0].after, ['fila']);

  const baseQ = getQ(base, 'card-queue-line-en-pt');
  const nextQ = getQ(next, 'card-queue-line-en-pt');
  assert.equal(baseQ.id, nextQ.id);
  assert.equal(baseQ.prompt, nextQ.prompt, 'a pergunta não mudou');
  assert.deepEqual(baseQ.options, nextQ.options, 'as opções não mudaram');
  assert.equal(baseQ.senseId, nextQ.senseId);

  assertFindingsShape(result.findings);
  assert.equal(result.findings.length, 2);
  const removedAnswer = result.blockers.find((f) => f.code === 'ACCEPTED_ANSWER_REMOVED');
  assert.ok(removedAnswer);
  assert.equal(removedAnswer.severity, 'bloqueio');
  assert.equal(removedAnswer.cardId, 'card-queue-line-en-pt');
  assert.equal(removedAnswer.field, 'acceptedAnswers');
  assert.equal(removedAnswer.direction, 'en-pt');
  assert.match(removedAnswer.reason, /bicha/);
  assert.match(removedAnswer.reason, /A pergunta e as opções não mudaram/);
  assert.match(removedAnswer.reason, /continua a ser apresentada/);
  assert.deepEqual(removedAnswer.before, ['fila', 'bicha']);
  assert.deepEqual(removedAnswer.after, ['fila']);

  const renamed = result.blockers.find((f) => f.code === 'ID_RENAMED_SUSPECTED');
  assert.ok(renamed);
  assert.equal(renamed.cardId, 'card-ticket-old-en-pt');
  assert.equal(renamed.field, 'id');
  assert.equal(renamed.direction, 'en-pt');
  assert.match(renamed.reason, /card-ticket-pass-en-pt/);
  assert.match(renamed.reason, /progresso/);
  assert.match(renamed.reason, /ID já distribuído/);
});

/* ---------------------------------------------------------------- acrescentar, alterar, retirar */

test('lote mínimo: acrescentado, retirado e alterações de campos com antes/depois', () => {
  const base = minimalBatch();
  const next = clone(base);
  next.questions = next.questions.filter((q) => q.id !== 'card-bank-river-pt-en');
  next.questions.push({
    id: 'card-bank-institution-v2',
    senseId: 'bank-institution',
    direction: 'en-pt',
    prompt: 'Novo enunciado ___ .',
    options: ['banco', 'cofre', 'margem'],
    acceptedAnswers: ['banco'],
    exampleIds: ['ex-bank-institution-1'],
    explanation: 'Nova explicação.',
  });
  const q = getQ(next, 'card-bank-river-en-pt');
  q.prompt = 'We sat on the ___ beside the river.';
  q.options = ['margem', 'banco', 'ribeira'];
  q.exampleIds = ['ex-bank-river-1', 'ex-bank-institution-1'];
  q.explanation = 'Nova explicação para margem.';

  const result = compareBatches(base, next);
  assertFindingsShape(result.findings);
  assert.equal(result.summary.added, 1);
  assert.equal(result.summary.removed, 1);
  assert.equal(result.summary.changed, 1);
  assert.equal(result.summary.renamedSuspects, 0);

  // O cartão novo tem outro sentido/direção face ao retirado? Não: card-bank-institution-v2
  // tem a mesma aceção/direção de um cartão que continua no lote, por isso não é pareado com o retirado.
  assert.deepEqual(result.added.map((c) => c.id), ['card-bank-institution-v2']);
  assert.deepEqual(result.removed.map((c) => c.id), ['card-bank-river-pt-en']);

  const idRemoved = result.blockers.find((f) => f.code === 'ID_REMOVED');
  assert.ok(idRemoved);
  assert.equal(idRemoved.cardId, 'card-bank-river-pt-en');
  assert.equal(idRemoved.field, 'id');
  assert.match(idRemoved.reason, /retirado do lote/);
  assert.match(idRemoved.reason, /progresso/);

  const added = result.warnings.find((f) => f.code === 'CARD_ADDED');
  assert.ok(added);
  assert.equal(added.cardId, 'card-bank-institution-v2');
  assert.equal(added.field, 'id');
  assert.match(added.reason, /Cartão novo/);

  const fields = result.changed[0].fields.map((f) => f.field).sort();
  assert.deepEqual(fields, ['exampleIds', 'explanation', 'options', 'prompt']);
  for (const code of ['PROMPT_CHANGED', 'OPTIONS_CHANGED', 'EXAMPLES_CHANGED', 'EXPLANATION_CHANGED']) {
    const f = result.warnings.find((x) => x.code === code);
    assert.ok(f, `aviso esperado em falta: ${code}`);
    assert.equal(f.cardId, 'card-bank-river-en-pt');
    assert.ok(f.reason.length > 10);
  }
  const examplesChanged = result.warnings.find((x) => x.code === 'EXAMPLES_CHANGED');
  assert.equal(examplesChanged.field, 'exampleIds');
  assert.match(examplesChanged.reason, /referências de exemplos mudaram/i);
  assert.deepEqual(examplesChanged.before, ['ex-bank-river-1']);
  assert.deepEqual(examplesChanged.after, ['ex-bank-river-1', 'ex-bank-institution-1']);
  // Não houve alteração de respostas aceites.
  assert.equal(result.findings.some((f) => f.field === 'acceptedAnswers'), false);
});

test('respostas aceites: remover é bloqueio; acrescentar é aviso para revisão humana', () => {
  // Acrescentar apenas (com a nova opção correspondente).
  let base = minimalBatch();
  let next = clone(base);
  let q = getQ(next, 'card-bank-institution-en-pt');
  q.options = ['banco', 'instituição', 'cofre'];
  q.acceptedAnswers = ['banco', 'instituição'];
  let result = compareBatches(base, next);
  assert.equal(result.blockers.some((f) => f.code.startsWith('ACCEPTED_ANSWER')), false);
  let f = result.warnings.find((x) => x.code === 'ACCEPTED_ANSWER_ADDED');
  assert.ok(f);
  assert.equal(f.severity, 'aviso');
  assert.equal(f.cardId, q.id);
  assert.equal(f.field, 'acceptedAnswers');
  assert.match(f.reason, /instituição/);
  assert.match(f.reason, /revisão humana|Confirmar manualmente/i);
  assert.deepEqual(f.before, ['banco']);
  assert.deepEqual(f.after, ['banco', 'instituição']);
  assert.ok(result.warnings.some((x) => x.code === 'OPTIONS_CHANGED'));

  // Remover apenas: bloqueio.
  base = clone(next);
  const next2 = clone(next);
  q = getQ(next2, 'card-bank-institution-en-pt');
  q.options = ['banco', 'instituição', 'cofre'];
  q.acceptedAnswers = ['banco'];
  result = compareBatches(base, next2);
  f = result.blockers.find((x) => x.code === 'ACCEPTED_ANSWER_REMOVED');
  assert.ok(f);
  assert.equal(f.cardId, q.id);
  assert.equal(f.field, 'acceptedAnswers');
  assert.match(f.reason, /instituição/);
  assert.match(f.reason, /A pergunta e as opções não mudaram/);
  assert.equal(f.before.includes('instituição'), true);
  assert.equal(f.after.includes('instituição'), false);

  // Mudança só de acentos/maiúsculas não é alteração de conjunto aceite.
  base = minimalBatch();
  next = clone(base);
  getQ(next, 'card-bank-institution-en-pt').acceptedAnswers = ['BANCO'];
  result = compareBatches(base, next);
  assert.equal(result.findings.some((f) => f.code.startsWith('ACCEPTED_ANSWER')), false);
});

test('IDs: mesmo ID com outra aceção/direção é bloqueio; renomeação e retirada simples também', () => {
  // Identidade alterada mantendo o ID.
  let base = minimalBatch();
  let next = clone(base);
  let q = getQ(next, 'card-bank-river-pt-en');
  q.senseId = 'bank-institution';
  let result = compareBatches(base, next);
  assertFindingsShape(result.findings);
  let f = result.blockers.find((x) => x.code === 'ID_IDENTITY_CHANGED' && x.field === 'senseId');
  assert.ok(f);
  assert.equal(f.cardId, 'card-bank-river-pt-en');
  assert.equal(f.direction, 'pt-en');
  assert.match(f.reason, /bank-institution/);
  assert.match(f.reason, /bank-river/);
  assert.equal(f.before, 'bank-river');
  assert.equal(f.after, 'bank-institution');

  // Mudança de direção mantendo o ID.
  next = clone(base);
  q = getQ(next, 'card-bank-river-en-pt');
  q.direction = 'pt-en';
  result = compareBatches(base, next);
  f = result.blockers.find((x) => x.code === 'ID_IDENTITY_CHANGED' && x.field === 'direction');
  assert.ok(f);
  assert.equal(f.cardId, 'card-bank-river-en-pt');
  assert.equal(f.before, 'en-pt');
  assert.equal(f.after, 'pt-en');

  // Renomeação provável: mesmo sentido e direção, ID novo.
  next = clone(base);
  getQ(next, 'card-bank-institution-en-pt').id = 'card-bank-instituicao-v2';
  result = compareBatches(base, next);
  assert.equal(result.summary.added, 1);
  assert.equal(result.summary.removed, 1);
  assert.equal(result.summary.renamedSuspects, 1);
  f = result.findings.find((x) => x.code === 'ID_RENAMED_SUSPECTED');
  assert.ok(f);
  assert.equal(f.severity, 'bloqueio');
  assert.equal(f.cardId, 'card-bank-institution-en-pt');
  assert.equal(f.field, 'id');
  assert.match(f.reason, /card-bank-instituicao-v2/);
  assert.equal(result.findings.some((x) => x.code === 'CARD_ADDED'), false);

  // Retirada simples sem par de renomeação.
  next = clone(base);
  next.questions = next.questions.filter((item) => item.id !== 'card-bank-institution-pt-en');
  result = compareBatches(base, next);
  f = result.findings.find((x) => x.code === 'ID_REMOVED');
  assert.ok(f);
  assert.equal(f.severity, 'bloqueio');
  assert.equal(f.cardId, 'card-bank-institution-pt-en');
  assert.equal(f.field, 'id');
  assert.equal(result.findings.some((x) => x.code === 'ID_RENAMED_SUSPECTED'), false);
});

test('exemplos: alteração do texto do exemplo referenciado e troca do primeiro exemplo', () => {
  // Mudar o texto do exemplo associado a dois cartões.
  const base = minimalBatch();
  const next = clone(base);
  next.examples.find((e) => e.id === 'ex-bank-institution-1').pt = 'Guardo as poupanças naquele banco, todos os meses.';
  let result = compareBatches(base, next);
  assertFindingsShape(result.findings);
  const contentFindings = result.warnings.filter((f) => f.code === 'EXAMPLE_CONTENT_CHANGED');
  assert.equal(contentFindings.length, 2);
  assert.deepEqual(contentFindings.map((f) => f.cardId).sort(), ['card-bank-institution-en-pt', 'card-bank-institution-pt-en']);
  const cf = contentFindings[0];
  assert.equal(cf.field, 'examples[ex-bank-institution-1].pt');
  assert.match(cf.reason, /exemplo «ex-bank-institution-1»/i);
  assert.equal(cf.before, 'Guardo as poupanças naquele banco.');
  assert.equal(cf.after, 'Guardo as poupanças naquele banco, todos os meses.');
  assert.equal(result.changed.some((c) => c.fields.some((x) => x.field === 'examples[ex-bank-institution-1].pt')), true);
  assert.equal(result.blockers.length, 0);

  // Trocar o primeiro exemplo mostrado.
  const n2 = clone(base);
  getQ(n2, 'card-bank-river-en-pt').exampleIds = ['ex-bank-institution-1', 'ex-bank-river-1'];
  result = compareBatches(base, n2);
  const ex = result.warnings.find((f) => f.code === 'EXAMPLES_CHANGED');
  assert.ok(ex);
  assert.equal(ex.cardId, 'card-bank-river-en-pt');
  assert.equal(ex.field, 'exampleIds');
  assert.match(ex.reason, /primeiro exemplo mostrado/i);
  assert.deepEqual(ex.before, ['ex-bank-river-1']);
  assert.deepEqual(ex.after, ['ex-bank-institution-1', 'ex-bank-river-1']);
});

/* ---------------------------------------------------------------- pureza e erros */

test('comparação não altera os lotes recebidos e não corrige nada', () => {
  const base = loadBase();
  const next = loadDemo();
  const baseBefore = clone(base);
  const nextBefore = clone(next);
  const baseValidationBefore = validateBatch(base);
  const baseAfter = clone(base);

  compareBatches(base, next);
  validateBatch(next, { distributed: base });
  validateBatch(base);

  assert.deepEqual(base, baseBefore, 'o lote anterior não foi alterado');
  assert.deepEqual(next, nextBefore, 'o lote novo não foi alterado');
  assert.deepEqual(validateBatch(base), baseValidationBefore, 'a validação é determinística');
  // As alterações intencionais continuam nos objetos originais (não há correção silenciosa).
  assert.equal(getQ(next, 'card-queue-line-en-pt').acceptedAnswers.includes('bicha'), false);
  assert.equal(getQ(base, 'card-queue-line-en-pt').acceptedAnswers.includes('bicha'), true);
  assert.ok(getQ(base, 'card-ticket-old-en-pt'));
  assert.ok(getQ(next, 'card-ticket-pass-en-pt'));
});

test('comparação rejeita entradas sem lista de perguntas', () => {
  const good = minimalBatch();
  assert.throws(() => compareBatches(null, good), TypeError);
  assert.throws(() => compareBatches(good, {}), TypeError);
  assert.throws(() => compareBatches({ questions: 'x' }, good), TypeError);
});
