import test from 'node:test';
import assert from 'node:assert/strict';

import { createAudioPlayer } from '../src/audio/player.js';
import { AUDIO_ERROR_CODES, createAudioError, normalizePlaybackFailure } from '../src/audio/errors.js';
import {
  TEST_QUESTIONS,
  createFakeAudioBackend,
  flushMicrotasks,
  makeTestCatalog,
} from './helpers/audio-fixtures.js';

function makePlayer(options = {}) {
  const catalog = makeTestCatalog();
  const backend = createFakeAudioBackend(options);
  const player = createAudioPlayer({ catalog, backend });
  return { player, backend, catalog };
}

/* ---------------------------------------------------------------- catálogo e reprodução normal */

test('setQuestion procura a gravação no catálogo local e não inicia reprodução sozinho', () => {
  const { player, backend } = makePlayer();
  const state = player.setQuestion(TEST_QUESTIONS[0]);

  assert.equal(state.status, 'ready');
  assert.equal(state.question.id, 'q1');
  assert.equal(state.recording.id, 'rec-one');
  assert.equal(state.recording.src, 'https://app.teste/audio/sounds/one.wav');
  assert.equal(state.hasPlayed, false);
  assert.equal(state.canPlay, true);
  assert.equal(state.canSkip, true);
  assert.equal(state.error, null);
  assert.equal(backend.log.plays.length, 0, 'carregar a pergunta não toca nem descarrega áudio');
  assert.equal(backend.log.loads.length, 0, 'o backend só é carregado quando o jogador toca em Ouvir');

  // Voltar a definir a mesma pergunta também não toca.
  player.setQuestion(TEST_QUESTIONS[0]);
  assert.equal(backend.log.plays.length, 0);
});

test('Ouvir inicia a gravação; o fim natural permite repetir sem erro', async () => {
  const { player, backend } = makePlayer();
  player.setQuestion(TEST_QUESTIONS[0]);
  const states = [];
  const unsubscribe = player.subscribe((snapshot) => states.push(snapshot.status));

  const tap = player.play();
  assert.equal(tap.accepted, true);
  assert.equal(tap.duplicate, false);
  assert.equal(player.getState().status, 'starting');
  assert.equal(player.getState().hasPlayed, false);

  backend.resolvePlay();
  await flushMicrotasks();
  assert.equal(player.getState().status, 'playing');
  assert.equal(player.getState().hasPlayed, true);
  assert.equal(player.getState().recording.id, 'rec-one');
  assert.equal(backend.log.loads[0].src, 'https://app.teste/audio/sounds/one.wav');
  assert.equal(backend.log.plays.length, 1);

  backend.emitEnded();
  assert.equal(player.getState().status, 'ended');
  assert.equal(player.getState().hasPlayed, true);
  assert.equal(player.getState().error, null);
  assert.ok(states.includes('starting') && states.includes('playing') && states.includes('ended'));

  // Repetir depois de terminar: nova tentativa, uma só reprodução.
  const again = player.play();
  assert.equal(again.accepted, true);
  backend.resolvePlay();
  await flushMicrotasks();
  assert.equal(player.getState().status, 'playing');
  assert.equal(backend.log.plays.length, 2);
  assert.equal(backend.log.maxConcurrent, 1);
  unsubscribe();

  // Parar durante a reprodução não é erro e não apaga o facto de já ter tocado.
  player.stop();
  assert.equal(player.getState().status, 'ended');
  assert.equal(player.getState().hasPlayed, true);
  assert.equal(backend.activeCount, 0);
});

/* ---------------------------------------------------------------- falhas distintas e saída segura */

test('ficheiro em falta: erro AUDIO_FILE_MISSING distinto, mensagem útil e repetição possível', async () => {
  const outcomes = { 'rec-one': 'missing' };
  const { player, backend } = makePlayer({ outcomes });
  player.setQuestion(TEST_QUESTIONS[0]);
  player.play();
  await flushMicrotasks();

  const state = player.getState();
  assert.equal(state.status, 'error');
  assert.equal(state.hasPlayed, false);
  assert.equal(state.error.code, AUDIO_ERROR_CODES.AUDIO_FILE_MISSING);
  assert.equal(state.error.title, 'Ficheiro de áudio em falta');
  assert.match(state.error.message, /não foi encontrado/);
  assert.match(state.error.message, /repetir ou saltar/);
  assert.match(state.error.message, /sem gastar tentativa nem perder pontos/);
  assert.equal(state.error.penalty, 'none');
  assert.equal(state.error.canSkip, true);
  assert.equal(state.error.canRetry, true);
  assert.equal(state.canPlay, true, 'pode tentar novamente');
  assert.equal(state.canSkip, true, 'pode saltar');
  assert.equal(state.error.recordingId, 'rec-one');

  // Repetir volta a tentar e pode resultar quando o ficheiro fica disponível.
  outcomes['rec-one'] = 'ok';
  const retry = player.play();
  assert.equal(retry.accepted, true);
  backend.resolvePlay();
  await flushMicrotasks();
  assert.equal(player.getState().status, 'playing');
  assert.equal(player.getState().hasPlayed, true);
  assert.equal(player.getState().error, null);
  assert.equal(backend.log.loads.length, 2);
});

test('gravação fora do catálogo: RECORDING_NOT_IN_CATALOG, sem tocar nada e com salto seguro', () => {
  const { player, backend } = makePlayer();
  const state = player.setQuestion({ id: 'q-sem-catalogo', recordingId: 'nao-existe' });

  assert.equal(state.status, 'error');
  assert.equal(state.error.code, AUDIO_ERROR_CODES.RECORDING_NOT_IN_CATALOG);
  assert.match(state.error.message, /nao-existe/);
  assert.match(state.error.message, /catálogo local/);
  assert.match(state.error.message, /saltar a pergunta sem gastar tentativa nem perder pontos/);
  assert.equal(state.error.canSkip, true);
  assert.equal(state.error.canRetry, false);
  assert.equal(state.canSkip, true);
  assert.equal(state.recording, null);
  assert.equal(backend.log.loads.length, 0);

  const tap = player.play();
  assert.equal(tap.accepted, false);
  assert.equal(tap.reason, 'NO_RECORDING');
  assert.equal(backend.log.plays.length, 0);

  // Saltar a pergunta: o leitor fica pronto para a seguinte, sem bloqueio.
  const next = player.setQuestion(TEST_QUESTIONS[1]);
  assert.equal(next.status, 'ready');
  assert.equal(next.recording.id, 'rec-two');
});

test('áudio ilegível: AUDIO_UNREADABLE é distinto de ficheiro em falta', async () => {
  const { player } = makePlayer({ outcomes: { 'rec-one': 'unreadable', 'rec-two': 'missing' } });

  player.setQuestion(TEST_QUESTIONS[0]);
  player.play();
  await flushMicrotasks();
  const unreadable = player.getState().error;
  assert.equal(unreadable.code, AUDIO_ERROR_CODES.AUDIO_UNREADABLE);
  assert.equal(unreadable.title, 'Áudio ilegível');
  assert.match(unreadable.message, /existe, mas não foi possível lê-lo como áudio/);
  assert.match(unreadable.message, /repetir ou saltar/);
  assert.equal(unreadable.canSkip, true);
  assert.equal(unreadable.penalty, 'none');

  player.setQuestion(TEST_QUESTIONS[1]);
  player.play();
  await flushMicrotasks();
  const missing = player.getState().error;
  assert.equal(missing.code, AUDIO_ERROR_CODES.AUDIO_FILE_MISSING);
  assert.notEqual(unreadable.code, missing.code);
  assert.notEqual(unreadable.message, missing.message);
  assert.notEqual(unreadable.title, missing.title);
});

test('reprodução bloqueada: PLAYBACK_BLOCKED, mensagem própria e nova tentativa por toque', async () => {
  const outcomes = { 'rec-one': 'blocked' };
  const { player, backend } = makePlayer({ outcomes });
  player.setQuestion(TEST_QUESTIONS[0]);
  player.play();
  await flushMicrotasks();

  let state = player.getState();
  assert.equal(state.status, 'error');
  assert.equal(state.hasPlayed, false);
  assert.equal(state.error.code, AUDIO_ERROR_CODES.PLAYBACK_BLOCKED);
  assert.equal(state.error.title, 'Reprodução bloqueada');
  assert.match(state.error.message, /browser bloqueou a reprodução/);
  assert.match(state.error.message, /Ouvir.*novamente/);
  assert.match(state.error.message, /saltar a pergunta sem gastar tentativa nem perder pontos/);
  assert.equal(state.error.canRetry, true);
  assert.equal(state.error.canSkip, true);
  assert.equal(state.canSkip, true);

  // Novo toque em Ouvir = nova tentativa; se o browser permitir, toca.
  outcomes['rec-one'] = 'ok';
  const retry = player.play();
  assert.equal(retry.accepted, true);
  assert.equal(player.getState().status, 'starting');
  assert.equal(player.getState().error, null);
  backend.resolvePlay();
  await flushMicrotasks();
  state = player.getState();
  assert.equal(state.status, 'playing');
  assert.equal(state.hasPlayed, true);
  assert.equal(state.error, null);
});

test('normalizePlaybackFailure distingue NotAllowedError, NotSupportedError e AbortError', () => {
  const blocked = normalizePlaybackFailure({ name: 'NotAllowedError' }, { recordingId: 'r1', file: 'sounds/a.wav' });
  assert.equal(blocked.code, AUDIO_ERROR_CODES.PLAYBACK_BLOCKED);
  const unsupported = normalizePlaybackFailure({ name: 'NotSupportedError' }, { recordingId: 'r1' });
  assert.equal(unsupported.code, AUDIO_ERROR_CODES.AUDIO_UNREADABLE);
  const aborted = normalizePlaybackFailure({ name: 'AbortError' });
  assert.deepEqual(aborted, { aborted: true });
  const direct = normalizePlaybackFailure({ code: AUDIO_ERROR_CODES.AUDIO_FILE_MISSING });
  assert.equal(direct.code, AUDIO_ERROR_CODES.AUDIO_FILE_MISSING);
  assert.equal(createAudioError('DESCONHECIDO').code, AUDIO_ERROR_CODES.PLAYBACK_FAILED);
});

/* ---------------------------------------------------------------- concorrência e mudança de pergunta */

test('toques rápidos em Ouvir não criam duas reproduções nem fila', async () => {
  const { player, backend } = makePlayer({ defer: true });
  player.setQuestion(TEST_QUESTIONS[0]);

  const first = player.play();
  const second = player.play();
  const third = player.play();
  assert.equal(first.accepted, true);
  assert.equal(second.accepted, false);
  assert.equal(second.duplicate, true);
  assert.equal(third.accepted, false);
  assert.equal(third.duplicate, true);
  assert.equal(backend.log.plays.length, 1, 'só uma chamada ao backend');
  assert.equal(backend.pendingCount, 1);
  assert.equal(backend.log.maxConcurrent, 1);

  backend.resolvePlay();
  await flushMicrotasks();
  assert.equal(player.getState().status, 'playing');

  // Tocar outra vez enquanto toca também é ignorado.
  const whilePlaying = player.play();
  assert.equal(whilePlaying.duplicate, true);
  assert.equal(backend.log.plays.length, 1);
  assert.equal(backend.log.maxConcurrent, 1);

  backend.emitEnded();
  assert.equal(player.getState().status, 'ended');
  const replay = player.play();
  assert.equal(replay.accepted, true);
  assert.equal(backend.log.plays.length, 2);
  backend.resolvePlay();
  await flushMicrotasks();
  assert.equal(player.getState().status, 'playing');
  assert.equal(backend.log.maxConcurrent, 1, 'nunca houve duas gravações em simultâneo');
  assert.equal(backend.pendingCount, 0);
});

test('mudar de pergunta durante a reprodução para o áudio antigo e ignora eventos atrasados', async () => {
  const { player, backend } = makePlayer({ defer: true });
  player.setQuestion(TEST_QUESTIONS[0]);
  player.play();
  const oldLoadId = backend.log.plays[0];
  backend.resolvePlay();
  await flushMicrotasks();
  assert.equal(player.getState().status, 'playing');
  assert.equal(backend.activeCount, 1);
  assert.equal(backend.log.maxConcurrent, 1);

  // Avançar depressa durante a reprodução: para tudo e prepara a pergunta seguinte.
  const state = player.setQuestion(TEST_QUESTIONS[1]);
  assert.equal(state.status, 'ready');
  assert.equal(state.recording.id, 'rec-two');
  assert.equal(state.hasPlayed, false);
  assert.equal(backend.activeCount, 0, 'a gravação anterior foi parada');
  assert.ok(backend.log.stops >= 1);

  // Eventos atrasados da gravação antiga não contaminam a pergunta nova.
  backend.emitEnded(oldLoadId);
  backend.emitError(oldLoadId, AUDIO_ERROR_CODES.AUDIO_UNREADABLE);
  assert.equal(player.getState().status, 'ready');
  assert.equal(player.getState().error, null);
  assert.equal(backend.activeCount, 0);

  // A gravação nova toca sozinha, sem sobreposição.
  player.play();
  const newLoadId = backend.log.plays.at(-1);
  assert.notEqual(newLoadId, oldLoadId);
  backend.resolvePlay();
  await flushMicrotasks();
  assert.equal(player.getState().status, 'playing');
  assert.equal(player.getState().recording.id, 'rec-two');
  assert.equal(backend.activeCount, 1);
  assert.equal(backend.log.maxConcurrent, 1);
  assert.equal(backend.log.plays.length, 2);
});

test('mudar de pergunta enquanto o áudio ainda prepara ignora a conclusão antiga', async () => {
  const { player, backend } = makePlayer({ defer: true });
  player.setQuestion(TEST_QUESTIONS[0]);
  const first = player.play();
  assert.equal(first.accepted, true);

  const next = player.setQuestion(TEST_QUESTIONS[1]);
  assert.equal(next.status, 'ready');
  assert.equal(next.question.id, 'q2');
  await flushMicrotasks(); // a promessa antiga foi abortada pelo stop
  assert.equal(player.getState().status, 'ready');
  assert.equal(player.getState().error, null);
  assert.equal(player.getState().hasPlayed, false);
  assert.equal(backend.activeCount, 0);

  player.play();
  backend.resolvePlay();
  await flushMicrotasks();
  assert.equal(player.getState().status, 'playing');
  assert.equal(player.getState().recording.id, 'rec-two');
  assert.equal(backend.log.maxConcurrent, 1);
});

test('erro durante a reprodução e eventos de tentativas antigas', async () => {
  const { player, backend } = makePlayer({ defer: true });
  player.setQuestion(TEST_QUESTIONS[0]);
  player.play();
  const loadId = backend.log.plays[0];
  backend.resolvePlay();
  await flushMicrotasks();
  assert.equal(player.getState().status, 'playing');

  backend.emitError(loadId, AUDIO_ERROR_CODES.AUDIO_FILE_MISSING);
  let state = player.getState();
  assert.equal(state.status, 'error');
  assert.equal(state.error.code, AUDIO_ERROR_CODES.AUDIO_FILE_MISSING);
  assert.equal(state.hasPlayed, true, 'já tinha começado a tocar');
  assert.equal(state.canSkip, true);

  // Parar e voltar a tocar invalida eventos da tentativa anterior.
  player.play();
  const secondLoad = backend.log.plays.at(-1);
  backend.resolvePlay();
  await flushMicrotasks();
  assert.equal(player.getState().status, 'playing');
  backend.emitEnded(loadId); // evento da tentativa antiga
  assert.equal(player.getState().status, 'playing', 'evento antigo é ignorado');
  assert.ok(loadId < secondLoad);
});

test('snapshots são independentes e subscribe devolve função para cancelar', () => {
  const { player } = makePlayer();
  player.setQuestion(TEST_QUESTIONS[0]);
  const before = player.getState();
  before.status = 'playing';
  before.recording.id = 'alterado';
  const after = player.getState();
  assert.equal(after.status, 'ready');
  assert.equal(after.recording.id, 'rec-one');

  const seen = [];
  const unsubscribe = player.subscribe((snapshot) => seen.push(snapshot.question?.id ?? snapshot.status));
  player.setQuestion(TEST_QUESTIONS[1]);
  assert.equal(seen.length, 1);
  unsubscribe();
  player.setQuestion(TEST_QUESTIONS[2]);
  assert.equal(seen.length, 1);

  player.setQuestion(null);
  assert.equal(player.getState().status, 'empty');
  assert.equal(player.getState().canSkip, false);
  const emptyTap = player.play();
  assert.equal(emptyTap.accepted, false);
  assert.equal(emptyTap.reason, 'NO_QUESTION');
});
