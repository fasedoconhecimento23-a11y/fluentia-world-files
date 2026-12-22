import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BATCH_CARD,
  NATURALNESS_DISCLAIMER,
  normalizeContentText,
  validateBatch,
  distributedRefsFromBatch,
  DIRECTION_LABELS,
} from '../src/content/validator.js';
import { clone, loadDemo, loadBase, minimalBatch } from './helpers/content-fixtures.js';

function codes(findings) {
  return findings.map((f) => f.code);
}

function getQ(batch, id) {
  const q = batch.questions.find((item) => item.id === id);
  assert.ok(q, `cartão ${id} não encontrado`);
  return q;
}

function getSense(batch, id) {
  for (const word of batch.words) {
    const sense = word.senses.find((item) => item.id === id);
    if (sense) return sense;
  }
  return null;
}

function assertWellFormedFindings(result) {
  for (const f of result.findings) {
    assert.ok(['bloqueio', 'aviso'].includes(f.severity), `gravidade inválida: ${f.severity}`);
    assert.ok(typeof f.cardId === 'string' && f.cardId.length > 0, 'cartão em falta no achado');
    assert.ok(typeof f.field === 'string' && f.field.length > 0, 'campo em falta no achado');
    assert.ok(typeof f.reason === 'string' && f.reason.length > 10, 'motivo em falta no achado');
    assert.ok(Object.hasOwn(DIRECTION_LABELS, f.direction), `direção inválida: ${f.direction}`);
    assert.ok(typeof f.code === 'string' && f.code.length > 0, 'código em falta');
  }
}

/* ---------------------------------------------------------------- dados de demonstração */

test('demo: 60 cartões, 30 aceções, 24 palavras, ambas as direções e casos pedidos', () => {
  const batch = loadDemo();
  assert.equal(batch.format, 'fluentia-world.content');
  assert.equal(batch.formatVersion, 1);
  assert.equal(batch.locale, 'pt-PT');
  assert.equal(batch.questions.length, 60);
  assert.equal(new Set(batch.questions.map((q) => q.id)).size, 60);
  assert.equal(batch.questions.filter((q) => q.direction === 'en-pt').length, 30);
  assert.equal(batch.questions.filter((q) => q.direction === 'pt-en').length, 30);
  assert.equal(batch.words.length, 24);
  assert.equal(batch.words.reduce((n, w) => n + w.senses.length, 0), 30);

  // Uma palavra com vários sentidos: interest (juros vs interesse), com exemplos distintos.
  const interest = batch.words.find((w) => w.en === 'interest');
  assert.deepEqual(interest.senses.map((s) => s.id).sort(), ['interest-curiosity', 'interest-finance']);
  assert.deepEqual(interest.senses.map((s) => s.pt).sort(), ['interesse', 'juros']);

  // Acentos preservados nos dados (não são normalizados no ficheiro nem no relatório).
  assert.equal(getSense(batch, 'match-fire').pt, 'fósforo');
  assert.equal(getSense(batch, 'peach-fruit').pt, 'pêssego');
  assert.ok(batch.examples.some((e) => e.pt.includes('fósforo')));

  // Variantes PT-PT: várias respostas aceites no mesmo cartão.
  assert.deepEqual(getQ(batch, 'card-lift-device-en-pt').acceptedAnswers, ['elevador', 'ascensor']);
  assert.deepEqual(getQ(batch, 'card-icecream-dessert-en-pt').acceptedAnswers, ['gelado', 'sorvete']);

  // A pergunta sobre juros não pode mostrar primeiro um exemplo de interesse pessoal.
  const juros = getQ(batch, 'card-interest-finance-en-pt');
  assert.equal(juros.exampleIds[0], 'ex-interest-curiosity-1');
  const primeiroExemplo = batch.examples.find((e) => e.id === juros.exampleIds[0]);
  assert.equal(primeiroExemplo.senseId, 'interest-curiosity');
  assert.match(primeiroExemplo.pt, /interesse/i);
});

test('demo: validação sem lote anterior encontra os bloqueios intencionais e os avisos humanos', () => {
  const result = validateBatch(loadDemo());
  assertWellFormedFindings(result);
  assert.equal(result.ok, false);
  assert.equal(result.requiresHumanReview, true);
  assert.equal(result.disclaimer, NATURALNESS_DISCLAIMER);
  assert.match(result.disclaimer, /Não avaliam a naturalidade/);

  const expectedBlockers = [
    ['PRIMARY_EXAMPLE_WRONG_SENSE', 'card-interest-finance-en-pt', 'exampleIds[0]', 'en-pt'],
    ['ACCEPTED_ANSWER_NOT_IN_OPTIONS', 'card-journey-trip-en-pt', 'options', 'en-pt'],
    ['ANSWER_IN_MULTIPLE_OPTIONS', 'card-match-fire-en-pt', 'options', 'en-pt'],
    ['QUESTION_WITHOUT_SENSE', 'card-clock-device-pt-en', 'senseId', 'pt-en'],
    ['MISSING_EXAMPLE', 'card-peach-fruit-pt-en', 'exampleIds', 'pt-en'],
    ['DUPLICATE_ID', BATCH_CARD, 'examples[30].id', 'lote'],
  ];
  assert.equal(result.blockers.length, 6);
  for (const [code, cardId, field, direction] of expectedBlockers) {
    const found = result.blockers.find((f) => f.code === code && f.cardId === cardId && f.field === field);
    assert.ok(found, `bloqueio esperado em falta: ${code} / ${cardId} / ${field}`);
    assert.equal(found.direction, direction);
    assert.ok(found.reason.length > 15);
  }

  const wrong = result.blockers.find((f) => f.code === 'PRIMARY_EXAMPLE_WRONG_SENSE');
  assert.match(wrong.reason, /ex-interest-curiosity-1/);
  assert.match(wrong.reason, /interest-curiosity/);
  assert.match(wrong.reason, /interest-finance/);
  assert.match(wrong.reason, /primeiro exemplo/i);

  const duplicates = result.blockers.find((f) => f.code === 'ANSWER_IN_MULTIPLE_OPTIONS');
  assert.match(duplicates.reason, /fósforo/);
  assert.match(duplicates.reason, /fosforo/);
  assert.match(duplicates.reason, /options\[0\]/);
  assert.match(duplicates.reason, /options\[1\]/);

  assert.equal(result.counts.blockers, 6);
  assert.equal(result.counts.warnings, 67);
  assert.equal(result.warnings.filter((f) => f.code === 'NATURALNESS_UNVERIFIED').length, 60);
  assert.equal(result.warnings.filter((f) => f.code === 'ACCEPTED_ANSWER_VARIANT_REVIEW').length, 6);
  assert.equal(result.warnings.filter((f) => f.code === 'PT_VARIANT_REVIEW').length, 1);
  const ptBr = result.warnings.find((f) => f.code === 'PT_VARIANT_REVIEW');
  assert.equal(ptBr.cardId, 'card-toilet-room-en-pt');
  assert.equal(ptBr.field, 'options[1]');
  assert.match(ptBr.reason, /banheiro/);
  assert.match(ptBr.reason, /português do Brasil/);

  // O cartão com variantes PT-PT válidas não tem bloqueios; só avisos de revisão humana.
  assert.equal(result.blockers.some((f) => f.cardId === 'card-lift-device-en-pt'), false);
  assert.ok(result.warnings.some((f) => f.code === 'ACCEPTED_ANSWER_VARIANT_REVIEW' && f.cardId === 'card-lift-device-en-pt'));
});

test('demo: com lote anterior, a perda de ID já distribuído é um bloqueio', () => {
  const demo = loadDemo();
  const base = loadBase();
  const refs = distributedRefsFromBatch(base);
  assert.equal(refs.length, 60);
  const result = validateBatch(demo, { distributed: base });
  assertWellFormedFindings(result);
  assert.equal(result.counts.blockers, 7);
  const lost = result.blockers.find((f) => f.code === 'DISTRIBUTED_ID_MISSING');
  assert.equal(lost.cardId, 'card-ticket-old-en-pt');
  assert.equal(lost.field, 'id');
  assert.equal(lost.direction, 'en-pt');
  assert.match(lost.reason, /já distribuído/);
  assert.match(lost.reason, /progresso/);
  // O ID novo não é, por si só, um bloqueio.
  assert.equal(result.blockers.some((f) => f.cardId === 'card-ticket-pass-en-pt'), false);
  // semantics: a lista de refs também é aceite diretamente
  assert.equal(validateBatch(demo, { distributed: refs }).counts.blockers, 7);
});

/* ---------------------------------------------------------------- revisão humana vs bloqueios */

test('lote mínimo válido: sem bloqueios, mas todos os cartões ficam para revisão humana', () => {
  const result = validateBatch(minimalBatch());
  assertWellFormedFindings(result);
  assert.equal(result.ok, true);
  assert.equal(result.counts.blockers, 0);
  assert.equal(result.blockers.length, 0);
  assert.equal(result.warnings.length, 4);
  assert.ok(result.warnings.every((f) => f.code === 'NATURALNESS_UNVERIFIED'));
  assert.equal(result.requiresHumanReview, true);
  assert.notEqual(result.disclaimer, '');
  assert.match(result.disclaimer, /não é uma aprovação linguística/i);
  // A ferramenta nunca emite um código ou resultado que declare a tradução natural.
  assert.equal(result.findings.some((f) => /^NATURAL$|NATURALNESS_OK|APPROVED/.test(f.code)), false);
  assert.equal(Object.hasOwn(result, 'natural'), false);
});

test('variantes PT-PT aceites: aviso para revisão humana, nunca bloqueio', () => {
  const batch = minimalBatch();
  const q = getQ(batch, 'card-bank-river-en-pt');
  q.options = ['margem', 'ribeira', 'banco'];
  q.acceptedAnswers = ['margem', 'ribeira'];
  const result = validateBatch(batch);
  assertWellFormedFindings(result);
  assert.equal(result.counts.blockers, 0);
  const variant = result.warnings.find((f) => f.code === 'ACCEPTED_ANSWER_VARIANT_REVIEW');
  assert.ok(variant);
  assert.equal(variant.cardId, 'card-bank-river-en-pt');
  assert.equal(variant.field, 'acceptedAnswers');
  assert.match(variant.reason, /margem/);
  assert.match(variant.reason, /ribeira/);
  assert.match(variant.reason, /revisão humana/i);
  assert.ok(result.ok, 'uma variante válida não pode ser bloqueada automaticamente');
});

test('normalização ignora maiúsculas, acentos e pontuação sem alterar o texto original', () => {
  assert.equal(normalizeContentText('  Fósforo! '), 'fosforo');
  assert.equal(normalizeContentText('PÊSSEGO'), 'pessego');
  assert.equal(normalizeContentText('Ação — já!'), 'acao ja');
  assert.equal(normalizeContentText('pequeno-almoço'), 'pequeno almoco');
  assert.equal(normalizeContentText('casa de banho'), 'casa de banho');

  const original = minimalBatch();
  original.words[0].senses[0].pt = 'pêssego';
  const q = getQ(original, 'card-bank-institution-en-pt');
  q.options = ['pêssego', 'maçã', 'cofre'];
  q.acceptedAnswers = ['pêssego'];
  assert.equal(validateBatch(original).counts.blockers, 0);

  // A mesma resposta em duas opções, mudando só acentos/maiúsculas/pontuação: bloqueio.
  const dup = clone(original);
  dup.questions[0].options = ['pêssego', 'PÊSSEGO!', 'maçã'];
  const r = validateBatch(dup);
  const f = r.blockers.find((x) => x.code === 'ANSWER_IN_MULTIPLE_OPTIONS');
  assert.ok(f);
  assert.equal(f.cardId, 'card-bank-institution-en-pt');
  assert.equal(f.field, 'options');
  assert.match(f.reason, /pêssego/);
  assert.match(f.reason, /PÊSSEGO!/);
  // O texto original com acentos não é alterado pela validação.
  assert.equal(dup.questions[0].options[0], 'pêssego');
  assert.equal(dup.questions[0].options[1], 'PÊSSEGO!');
});

/* ---------------------------------------------------------------- IDs duplicados */

test('IDs duplicados: cartão, aceção, exemplo e palavra', () => {
  // Cartão
  let batch = minimalBatch();
  getQ(batch, 'card-bank-river-pt-en').id = 'card-bank-institution-en-pt';
  let result = validateBatch(batch);
  let f = result.blockers.find((x) => x.code === 'DUPLICATE_ID' && x.cardId === 'card-bank-institution-en-pt');
  assert.ok(f);
  assert.equal(f.field, 'id');
  assert.match(f.reason, /duplicado/i);

  // Aceção
  batch = minimalBatch();
  batch.words[0].senses[1].id = 'bank-institution';
  result = validateBatch(batch);
  f = result.blockers.find((x) => x.code === 'DUPLICATE_ID' && x.field === 'words[0].senses[1].id');
  assert.ok(f);
  assert.equal(f.cardId, BATCH_CARD);
  assert.match(f.reason, /ID de aceção duplicado/);

  // Exemplo
  batch = minimalBatch();
  batch.examples[1].id = 'ex-bank-institution-1';
  result = validateBatch(batch);
  f = result.blockers.find((x) => x.code === 'DUPLICATE_ID' && x.field === 'examples[1].id');
  assert.ok(f);
  assert.match(f.reason, /ID de exemplo duplicado/);

  // Palavra
  batch = minimalBatch();
  batch.words.push({ ...clone(batch.words[0]), senses: [clone(batch.words[0].senses[0])] });
  result = validateBatch(batch);
  f = result.blockers.find((x) => x.code === 'DUPLICATE_ID' && x.field === 'words[1].id');
  assert.ok(f);
  assert.match(f.reason, /ID de palavra duplicado/);

  // IDs com formato inválido
  batch = minimalBatch();
  getQ(batch, 'card-bank-river-en-pt').id = 'cartão com espaços';
  result = validateBatch(batch);
  assert.ok(result.blockers.some((x) => x.code === 'INVALID_ID' && x.cardId === 'cartão com espaços' && x.field === 'id'));
  assertWellFormedFindings(result);
});

/* ---------------------------------------------------------------- perguntas sem aceção */

test('perguntas sem aceção: senseId em falta ou inexistente', () => {
  for (const mutate of [
    (q) => { delete q.senseId; },
    (q) => { q.senseId = 'bank-inexistente'; },
    (q) => { q.senseId = ''; },
  ]) {
    const batch = minimalBatch();
    mutate(getQ(batch, 'card-bank-river-en-pt'));
    const result = validateBatch(batch);
    assertWellFormedFindings(result);
    const own = result.findings.filter((f) => f.cardId === 'card-bank-river-en-pt' && f.code !== 'NATURALNESS_UNVERIFIED');
    assert.equal(own.length, 1, 'pergunta sem aceção deve gerar um único bloqueio próprio');
    assert.equal(own[0].code, 'QUESTION_WITHOUT_SENSE');
    assert.equal(own[0].severity, 'bloqueio');
    assert.equal(own[0].field, 'senseId');
    assert.equal(own[0].direction, 'en-pt');
  }
});

/* ---------------------------------------------------------------- opções e respostas aceites */

test('respostas presentes em duas opções e opções duplicadas', () => {
  // Resposta aceite presente em duas opções (maiúsculas diferentes).
  let batch = minimalBatch();
  let q = getQ(batch, 'card-bank-institution-en-pt');
  q.options = ['banco', 'BANCO', 'cofre'];
  let result = validateBatch(batch);
  let f = result.blockers.find((x) => x.code === 'ANSWER_IN_MULTIPLE_OPTIONS');
  assert.ok(f);
  assert.equal(f.cardId, q.id);
  assert.equal(f.field, 'options');
  assert.equal(f.direction, 'en-pt');
  assert.match(f.reason, /«banco»/);
  assert.match(f.reason, /BANCO/);
  assert.equal(result.blockers.some((x) => x.code === 'DUPLICATE_OPTION'), false, 'não duplica o bloqueio');

  // Duas opções distratoras equivalentes.
  batch = minimalBatch();
  q = getQ(batch, 'card-bank-institution-en-pt');
  q.options = ['banco', 'cofre', 'COFRE!'];
  result = validateBatch(batch);
  f = result.blockers.find((x) => x.code === 'DUPLICATE_OPTION');
  assert.ok(f);
  assert.equal(f.cardId, q.id);
  assert.equal(f.field, 'options');
  assert.match(f.reason, /cofre/i);

  // Resposta aceite que não aparece em nenhuma opção.
  batch = minimalBatch();
  q = getQ(batch, 'card-bank-institution-en-pt');
  q.acceptedAnswers = ['banco', 'instituição'];
  result = validateBatch(batch);
  f = result.blockers.find((x) => x.code === 'ACCEPTED_ANSWER_NOT_IN_OPTIONS');
  assert.ok(f);
  assert.equal(f.cardId, q.id);
  assert.equal(f.field, 'options');
  assert.match(f.reason, /instituição/);
  assert.match(f.reason, /não aparece em nenhuma opção/);
});

test('tradução canónica e termo inglês têm de estar nas respostas aceites', () => {
  let batch = minimalBatch();
  let q = getQ(batch, 'card-bank-institution-en-pt');
  q.options = ['banco', 'cofre', 'margem'];
  q.acceptedAnswers = ['cofre'];
  let result = validateBatch(batch);
  let f = result.blockers.find((x) => x.code === 'SENSE_TRANSLATION_NOT_ACCEPTED');
  assert.ok(f);
  assert.equal(f.cardId, q.id);
  assert.equal(f.field, 'acceptedAnswers');
  assert.match(f.reason, /banco/);
  assert.match(f.reason, /rejeita a sua própria tradução/);

  batch = minimalBatch();
  q = getQ(batch, 'card-bank-institution-pt-en');
  q.options = ['bank', 'bench', 'shore'];
  q.acceptedAnswers = ['shore'];
  result = validateBatch(batch);
  f = result.blockers.find((x) => x.code === 'WORD_NOT_ACCEPTED');
  assert.ok(f);
  assert.equal(f.cardId, q.id);
  assert.equal(f.field, 'acceptedAnswers');
  assert.match(f.reason, /bank/);
});

/* ---------------------------------------------------------------- exemplos */

test('exemplos: referência ao sentido errado (primeiro exemplo e restantes), em falta ou inexistente', () => {
  // Primeiro exemplo pertence à outra aceção.
  let batch = minimalBatch();
  let q = getQ(batch, 'card-bank-institution-en-pt');
  q.exampleIds = ['ex-bank-river-1', 'ex-bank-institution-1'];
  let result = validateBatch(batch);
  let f = result.blockers.find((x) => x.code === 'PRIMARY_EXAMPLE_WRONG_SENSE');
  assert.ok(f);
  assert.equal(f.cardId, q.id);
  assert.equal(f.field, 'exampleIds[0]');
  assert.match(f.reason, /ex-bank-river-1/);
  assert.match(f.reason, /bank-river/);
  assert.match(f.reason, /bank-institution/);
  assert.equal(result.blockers.some((x) => x.code === 'EXAMPLE_WRONG_SENSE'), false);

  // Exemplo secundário pertence à outra aceção.
  batch = minimalBatch();
  q = getQ(batch, 'card-bank-institution-en-pt');
  q.exampleIds = ['ex-bank-institution-1', 'ex-bank-river-1'];
  result = validateBatch(batch);
  f = result.blockers.find((x) => x.code === 'EXAMPLE_WRONG_SENSE');
  assert.ok(f);
  assert.equal(f.field, 'exampleIds[1]');
  assert.equal(result.blockers.some((x) => x.code === 'PRIMARY_EXAMPLE_WRONG_SENSE'), false);

  // Cartão sem exemplo.
  batch = minimalBatch();
  q = getQ(batch, 'card-bank-river-pt-en');
  q.exampleIds = [];
  result = validateBatch(batch);
  f = result.blockers.find((x) => x.code === 'MISSING_EXAMPLE');
  assert.ok(f);
  assert.equal(f.cardId, q.id);
  assert.equal(f.field, 'exampleIds');
  assert.equal(f.direction, 'pt-en');

  // Referência para exemplo inexistente.
  batch = minimalBatch();
  q = getQ(batch, 'card-bank-river-en-pt');
  q.exampleIds = ['ex-nao-existe'];
  result = validateBatch(batch);
  f = result.blockers.find((x) => x.code === 'EXAMPLE_NOT_FOUND');
  assert.ok(f);
  assert.equal(f.field, 'exampleIds[0]');
  assert.match(f.reason, /ex-nao-existe/);
});

/* ---------------------------------------------------------------- IDs já distribuídos */

test('IDs já distribuídos: remoção, reatribuição de aceção/direção e IDs novos permitidos', () => {
  const base = minimalBatch();

  // Remoção de um ID.
  let next = minimalBatch();
  next.questions = next.questions.filter((q) => q.id !== 'card-bank-river-pt-en');
  let result = validateBatch(next, { distributed: base });
  let f = result.blockers.find((x) => x.code === 'DISTRIBUTED_ID_MISSING');
  assert.ok(f);
  assert.equal(f.cardId, 'card-bank-river-pt-en');
  assert.equal(f.field, 'id');
  assert.equal(f.direction, 'pt-en');
  assert.match(f.reason, /desapareceu/);

  // Mesmo ID passa a apontar para outra aceção e outra direção.
  next = minimalBatch();
  const moved = getQ(next, 'card-bank-institution-pt-en');
  moved.senseId = 'bank-river';
  moved.direction = 'en-pt';
  result = validateBatch(next, { distributed: base });
  const changed = result.blockers.filter((x) => x.code === 'DISTRIBUTED_ID_CHANGED' && x.cardId === 'card-bank-institution-pt-en');
  assert.equal(changed.length, 2);
  assert.deepEqual(changed.map((x) => x.field).sort(), ['direction', 'senseId']);
  assert.ok(changed.every((x) => x.severity === 'bloqueio' && x.reason.length > 20));

  // ID novo (não distribuído) é permitido; o antigo continua presente.
  next = minimalBatch();
  next.questions.push({
    ...clone(next.questions[0]),
    id: 'card-bank-institution-v2',
  });
  // O cartão duplicado de sentido/direção gera DUPLICATE_SENSE_DIRECTION, mas não um erro de ID distribuído.
  result = validateBatch(next, { distributed: base });
  assert.equal(result.blockers.some((x) => x.code.startsWith('DISTRIBUTED_') && x.cardId === 'card-bank-institution-v2'), false);
});

/* ---------------------------------------------------------------- entradas inválidas */

test('entradas malformadas devolvem bloqueios sem lançar e todos os achados têm cartão, campo e motivo', () => {
  const inputs = [
    null,
    undefined,
    [],
    'texto',
    42,
    {},
    { format: 'outro', formatVersion: 2, locale: 'en-GB' },
    {
      format: 'fluentia-world.content',
      formatVersion: 99,
      batchId: 'x',
      title: 'x',
      locale: 'pt-PT',
      words: 'não é lista',
      examples: null,
      questions: [null, { id: 'sem-tudo' }],
    },
    {
      format: 'fluentia-world.content',
      formatVersion: 1,
      batchId: '',
      title: '',
      locale: 'pt-BR',
      words: [],
      examples: [],
      questions: [],
    },
  ];
  for (const input of inputs) {
    let result;
    assert.doesNotThrow(() => { result = validateBatch(input); });
    assert.equal(result.ok, false);
    assert.ok(result.blockers.length > 0);
    assertWellFormedFindings(result);
    assert.equal(result.requiresHumanReview, true);
  }

  const wrongVersion = validateBatch({
    format: 'fluentia-world.content',
    formatVersion: 2,
    batchId: 'x',
    title: 'x',
    locale: 'pt-PT',
    words: [],
    examples: [],
    questions: [],
  });
  const versionFinding = wrongVersion.blockers.find((f) => f.code === 'UNSUPPORTED_FORMAT_VERSION');
  assert.ok(versionFinding);
  assert.equal(versionFinding.field, 'formatVersion');
  assert.equal(versionFinding.cardId, BATCH_CARD);

  const base = minimalBatch();
  const mutated = minimalBatch();
  mutated.words[0].senses[0].definition = { en: 3, pt: '' };
  assertWellFormedFindings(validateBatch(mutated, { distributed: base }));
});
