import test from 'node:test';
import assert from 'node:assert/strict';

import { createAudioPlayer } from '../src/audio/player.js';
import { createDemoController, DEMO_QUESTIONS, DEMO_POINTS_PER_CORRECT } from '../audio/demo-controller.js';
import { AUDIO_ERROR_CODES } from '../src/audio/errors.js';
import { createFakeAudioBackend, flushMicrotasks, makeDemoCatalog } from './helpers/audio-fixtures.js';

function setupDemo(options = {}) {
  const catalog = makeDemoCatalog();
  const backend = createFakeAudioBackend(options);
  const player = createAudioPlayer({ catalog, backend });
  const controller = createDemoController({ player });
  return { controller, player, backend, catalog };
}

async function startListeningWithSuccess(ctx, questionIndex = 0) {
  ctx.controller.start();
  for (let i = 0; i < questionIndex; i += 1) {
    ctx.controller.skip();
  }
  ctx.controller.listen();
  if (ctx.backend.log.plays.length > 0) ctx.backend.resolvePlay();
  await flushMicrotasks();
}

/* ---------------------------------------------------------------- salto sem penalização */

test('enquanto o áudio não toca: repetir e saltar não gastam tentativa nem perdem pontos', async () => {
  const ctx = setupDemo({ outcomes: { 'demo-tone-high': 'missing', 'demo-tone-two-low': 'missing', 'demo-tone-three-rising': 'missing' } });
  const { controller, backend } = ctx;
  controller.start();

  // Sem áudio ouvido, responder é recusado (não há tentativa nem acerto).
  const early = controller.answer('one-high');
  assert.equal(early.accepted, false);
  assert.equal(early.reason, 'AUDIO_NOT_STARTED');
  assert.equal(controller.getState().attempts, 0);

  // Ouvir falha: ficheiro em falta, estado de erro seguro.
  const firstListen = controller.listen();
  assert.equal(firstListen.accepted, true);
  await flushMicrotasks();
  let view = controller.getState();
  assert.equal(view.audio.status, 'error');
  assert.equal(view.audio.error.code, AUDIO_ERROR_CODES.AUDIO_FILE_MISSING);
  assert.equal(view.canAnswer, false, 'as respostas continuam bloqueadas sem áudio');
  assert.equal(view.attempts, 0);
  assert.equal(view.points, 0);
  assert.equal(view.correct, 0);
  assert.equal(view.skipped, 0);

  // Repetir (outro toque em Ouvir) tenta outra vez, mas continua sem penalizar.
  const retry = controller.listen();
  assert.equal(retry.accepted, true);
  await flushMicrotasks();
  view = controller.getState();
  assert.equal(view.audio.status, 'error');
  assert.equal(backend.log.plays.length, 2);
  assert.equal(view.attempts, 0);
  assert.equal(view.points, 0);
  assert.equal(view.correct, 0);

  // Saltar: avança, não conta como acerto, não gasta tentativa e não tira pontos.
  const skipped = controller.skip();
  assert.equal(skipped.accepted, true);
  assert.equal(skipped.skipped, true);
  assert.equal(skipped.attempts, 0);
  assert.equal(skipped.correct, 0);
  assert.equal(skipped.points, 0);
  view = controller.getState();
  assert.equal(view.index, 1);
  assert.equal(view.phase, 'listening');
  assert.equal(view.skipped, 1);
  assert.equal(view.attempts, 0);
  assert.equal(view.points, 0);
  assert.equal(view.correct, 0);
  assert.equal(view.question.id, 'demo-q2');
  assert.equal(view.canAnswer, false);
  assert.match(view.flash, /Nenhuma tentativa gasta e nenhum ponto perdido/);

  // Saltar as restantes até ao resumo: tudo a zero, exceto saltos.
  assert.equal(controller.skip().accepted, true);
  assert.equal(controller.skip().accepted, true);
  view = controller.getState();
  assert.equal(view.phase, 'summary');
  assert.equal(view.attempts, 0);
  assert.equal(view.correct, 0);
  assert.equal(view.points, 0);
  assert.equal(view.skipped, 3);
  assert.equal(view.question, null);
  assert.equal(view.audio.status, 'empty');
  assert.equal(view.canAnswer, false);

  // Saltar depois do resumo não faz nada.
  const afterSummary = controller.skip();
  assert.equal(afterSummary.accepted, false);
  assert.equal(afterSummary.reason, 'CANNOT_SKIP');
});

test('falha bloqueada ou ilegível: salto seguro e resumo sem penalização; repetir depois funciona', async () => {
  const outcomes = { 'demo-tone-high': 'blocked', 'demo-tone-two-low': 'unreadable' };
  const ctx = setupDemo({ outcomes });
  const { controller, backend } = ctx;
  controller.start();

  controller.listen();
  await flushMicrotasks();
  let view = controller.getState();
  assert.equal(view.audio.error.code, AUDIO_ERROR_CODES.PLAYBACK_BLOCKED);
  assert.equal(view.attempts, 0);
  assert.equal(view.points, 0);
  // Saltar durante o erro bloqueado.
  controller.skip();
  view = controller.getState();
  assert.equal(view.index, 1);
  assert.equal(view.skipped, 1);
  assert.equal(view.attempts, 0);

  controller.listen();
  await flushMicrotasks();
  view = controller.getState();
  assert.equal(view.audio.error.code, AUDIO_ERROR_CODES.AUDIO_UNREADABLE);
  assert.equal(view.attempts, 0);
  // Agora o ficheiro fica bom e o jogador repete.
  outcomes['demo-tone-two-low'] = 'ok';
  const retry = controller.listen();
  assert.equal(retry.accepted, true);
  backend.resolvePlay();
  await flushMicrotasks();
  view = controller.getState();
  assert.equal(view.audio.status, 'playing');
  assert.equal(view.audio.hasPlayed, true);
  assert.equal(view.canAnswer, true);
  assert.equal(view.attempts, 0);

  // Responde certo: aí sim gasta uma tentativa e ganha pontos.
  const answer = controller.answer('two-low');
  assert.equal(answer.accepted, true);
  assert.equal(answer.correct, true);
  view = controller.getState();
  assert.equal(view.phase, 'feedback');
  assert.equal(view.attempts, 1);
  assert.equal(view.correct, 1);
  assert.equal(view.points, DEMO_POINTS_PER_CORRECT);
  assert.equal(view.audio.status, 'ended', 'o áudio para ao responder');
  assert.equal(backend.activeCount, 0);
});

/* ---------------------------------------------------------------- respostas e pontuação da demo */

test('resposta certa e errada contam uma única tentativa; duplo toque não duplica', async () => {
  const { controller, backend } = setupDemo();
  await startListeningWithSuccess({ controller, backend });

  let view = controller.getState();
  assert.equal(view.audio.status, 'playing');
  assert.equal(view.canAnswer, true);
  assert.equal(view.attempts, 0);

  const first = controller.answer('one-high');
  assert.equal(first.accepted, true);
  assert.equal(first.correct, true);
  view = controller.getState();
  assert.equal(view.phase, 'feedback');
  assert.equal(view.feedback.isCorrect, true);
  assert.equal(view.feedback.correctOptionId, 'one-high');
  assert.equal(view.attempts, 1);
  assert.equal(view.correct, 1);
  assert.equal(view.points, DEMO_POINTS_PER_CORRECT);

  // Duplo toque na mesma resposta: ignorado.
  const duplicate = controller.answer('one-high');
  assert.equal(duplicate.accepted, false);
  assert.equal(duplicate.reason, 'NOT_LISTENING');
  assert.equal(controller.getState().attempts, 1);
  assert.equal(controller.getState().points, DEMO_POINTS_PER_CORRECT);

  // next antes do feedback não avança; depois do feedback avança uma vez.
  controller.next();
  view = controller.getState();
  assert.equal(view.index, 1);
  assert.equal(view.phase, 'listening');
  assert.equal(view.attempts, 1);
  assert.equal(view.points, DEMO_POINTS_PER_CORRECT);
  const lateNext = controller.next();
  assert.equal(lateNext.accepted, false, 'repetir next não salta a pergunta seguinte');
  assert.equal(controller.getState().index, 1);

  // Segunda pergunta: ouvir e responder errado.
  controller.listen();
  backend.resolvePlay();
  await flushMicrotasks();
  const wrong = controller.answer('three-rising');
  assert.equal(wrong.accepted, true);
  assert.equal(wrong.correct, false);
  view = controller.getState();
  assert.equal(view.phase, 'feedback');
  assert.equal(view.feedback.isCorrect, false);
  assert.equal(view.feedback.correctOptionId, 'two-low');
  assert.equal(view.attempts, 2);
  assert.equal(view.correct, 1);
  assert.equal(view.points, DEMO_POINTS_PER_CORRECT, 'resposta errada não dá pontos');

  controller.next();
  view = controller.getState();
  assert.equal(view.index, 2);
  assert.equal(view.isLast, true);
  assert.equal(view.attempts, 2);

  // Última pergunta: ouvir, responder certo e ver o resumo.
  controller.listen();
  backend.resolvePlay();
  await flushMicrotasks();
  controller.answer('three-rising');
  controller.next();
  view = controller.getState();
  assert.equal(view.phase, 'summary');
  assert.equal(view.attempts, 3);
  assert.equal(view.correct, 2);
  assert.equal(view.skipped, 0);
  assert.equal(view.points, 2 * DEMO_POINTS_PER_CORRECT);
  assert.equal(view.question, null);

  // Recomeçar limpa tudo.
  controller.start();
  view = controller.getState();
  assert.equal(view.phase, 'listening');
  assert.equal(view.index, 0);
  assert.equal(view.attempts, 0);
  assert.equal(view.correct, 0);
  assert.equal(view.skipped, 0);
  assert.equal(view.points, 0);
  assert.equal(view.audio.status, 'ready');
});

test('saltar durante a reprodução para o áudio e não penaliza', async () => {
  const { controller, backend } = setupDemo({ defer: true });
  controller.start();
  controller.listen();
  backend.resolvePlay();
  await flushMicrotasks();
  assert.equal(controller.getState().audio.status, 'playing');
  assert.equal(backend.activeCount, 1);
  const oldLoadId = backend.log.plays[0];

  const skipped = controller.skip();
  assert.equal(skipped.accepted, true);
  const view = controller.getState();
  assert.equal(view.index, 1);
  assert.equal(view.phase, 'listening');
  assert.equal(view.audio.status, 'ready');
  assert.equal(view.audio.recording.id, 'demo-tone-two-low');
  assert.equal(view.audio.hasPlayed, false);
  assert.equal(view.attempts, 0);
  assert.equal(view.correct, 0);
  assert.equal(view.points, 0);
  assert.equal(view.skipped, 1);
  assert.equal(backend.activeCount, 0, 'a gravação anterior não continua');

  backend.emitEnded(oldLoadId); // evento atrasado da gravação anterior
  assert.equal(controller.getState().audio.status, 'ready');

  // A pergunta seguinte toca normalmente e sem sobreposição.
  controller.listen();
  backend.resolvePlay();
  await flushMicrotasks();
  assert.equal(controller.getState().audio.status, 'playing');
  assert.equal(controller.getState().audio.recording.id, 'demo-tone-two-low');
  assert.equal(backend.log.maxConcurrent, 1);
});

/* ---------------------------------------------------------------- toques rápidos */

test('toques rápidos em Ouvir na demo: só uma reprodução e contadores intactos', async () => {
  const { controller, backend } = setupDemo({ defer: true });
  controller.start();
  const a = controller.listen();
  const b = controller.listen();
  const c = controller.listen();
  assert.equal(a.accepted, true);
  assert.equal(b.accepted, false);
  assert.equal(b.duplicate, true);
  assert.equal(c.duplicate, true);
  await flushMicrotasks();
  assert.equal(backend.log.plays.length, 1);
  assert.equal(backend.log.maxConcurrent, 1);
  assert.equal(controller.getState().audio.status, 'starting');
  assert.equal(controller.getState().attempts, 0);
  assert.equal(controller.getState().points, 0);

  backend.resolvePlay();
  await flushMicrotasks();
  assert.equal(controller.getState().audio.status, 'playing');
  assert.equal(controller.getState().canAnswer, true);
  const whilePlaying = controller.listen();
  assert.equal(whilePlaying.duplicate, true);
  assert.equal(backend.log.plays.length, 1);
  assert.equal(backend.log.maxConcurrent, 1);
  assert.equal(controller.getState().attempts, 0);
});

test('falha a meio da reprodução não bloqueia: o jogador pode repetir ou saltar sem penalização', async () => {
  const { controller, backend } = setupDemo();
  await startListeningWithSuccess({ controller, backend });
  const loadId = backend.log.plays[0];
  assert.equal(controller.getState().audio.status, 'playing');
  backend.emitError(loadId, AUDIO_ERROR_CODES.AUDIO_UNREADABLE);
  let view = controller.getState();
  assert.equal(view.audio.status, 'error');
  assert.equal(view.audio.hasPlayed, true);
  assert.equal(view.attempts, 0);
  assert.equal(view.points, 0);

  // Saltar continua disponível e sem custo.
  const skipped = controller.skip();
  assert.equal(skipped.accepted, true);
  view = controller.getState();
  assert.equal(view.index, 1);
  assert.equal(view.attempts, 0);
  assert.equal(view.points, 0);
  assert.equal(view.skipped, 1);
  assert.equal(view.audio.status, 'ready');
});

test('a demonstração usa as três gravações do catálogo local, uma por pergunta', () => {
  const catalog = makeDemoCatalog();
  assert.equal(DEMO_QUESTIONS.length, 3);
  assert.equal(new Set(DEMO_QUESTIONS.map((q) => q.recordingId)).size, 3);
  for (const question of DEMO_QUESTIONS) {
    assert.ok(catalog.find(question.recordingId), `gravação em falta no catálogo: ${question.recordingId}`);
    assert.ok(question.options.some((option) => option.id === question.correctOptionId));
  }
});
