import test from 'node:test';
import assert from 'node:assert/strict';

import { createWebAudioBackend } from '../src/audio/web-backend.js';
import { AUDIO_ERROR_CODES } from '../src/audio/errors.js';
import { createFakeAudio, createFakeFetch, flushMicrotasks } from './helpers/audio-fixtures.js';

const REC_ONE = { id: 'rec-one', src: 'https://app.teste/audio/sounds/one.wav', file: 'sounds/one.wav' };
const REC_TWO = { id: 'rec-two', src: 'https://app.teste/audio/sounds/two.wav', file: 'sounds/two.wav' };

function setup({ playImpl, statuses = {} } = {}) {
  const audios = [];
  const fetchImpl = createFakeFetch(statuses);
  const backend = createWebAudioBackend({
    audioFactory: (src) => {
      const audio = createFakeAudio({ playImpl });
      audio.requestedSrc = src;
      audios.push(audio);
      return audio;
    },
    fetchImpl,
  });
  const events = [];
  backend.setEventHandler((event) => events.push(event));
  return { backend, audios, fetchImpl, events };
}

function rejection(name, message = name) {
  const error = new Error(message);
  error.name = name;
  return error;
}

test('adaptador web: um elemento por tentativa, play local, ended e limpeza completa em stop', async () => {
  const { backend, audios, fetchImpl, events } = setup();
  backend.load(REC_ONE, 11);
  const audio = audios[0];

  assert.equal(audios.length, 1);
  assert.equal(audio.requestedSrc, REC_ONE.src);
  assert.equal(audio.src, REC_ONE.src);
  assert.equal(audio.preload, 'none', 'não pré-carrega nem descarrega antes do toque');
  assert.equal(audio.playCalls, 0, 'load não inicia reprodução');
  assert.equal(fetchImpl.calls.length, 0, 'load não faz pedidos de rede');

  const result = await backend.play(11);
  assert.deepEqual(result, { ok: true });
  assert.equal(audio.playCalls, 1);

  audio.emit('ended');
  assert.deepEqual(events, [{ type: 'ended', loadId: 11 }]);

  backend.stop();
  assert.equal(audio.paused, true);
  assert.equal(audio.removedSrc, true);
  assert.equal(audio.listenerCount('ended'), 0);
  assert.equal(audio.listenerCount('error'), 0);
  audio.emit('ended');
  assert.equal(events.length, 1, 'eventos depois de stop são ignorados');
});

test('adaptador web: ficheiro em falta (404 ou rede em baixo) → AUDIO_FILE_MISSING', async () => {
  for (const statuses of [{ [REC_ONE.src]: 404 }, { [REC_ONE.src]: 'throw' }]) {
    const { backend, fetchImpl, events } = setup({
      playImpl: () => Promise.reject(rejection('NotSupportedError', 'sem fonte suportada')),
      statuses,
    });
    backend.load(REC_ONE, 1);
    const result = await backend.play(1);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, AUDIO_ERROR_CODES.AUDIO_FILE_MISSING);
    assert.equal(result.error.code, 'AUDIO_FILE_MISSING');
    assert.deepEqual(fetchImpl.calls, [REC_ONE.src], 'a leitura de confirmação usa o URL local do catálogo');
    assert.equal(events.length, 0);
  }
});

test('adaptador web: ficheiro existe mas não é áudio legível → AUDIO_UNREADABLE, distinto de falta', async () => {
  const { backend, fetchImpl, audios } = setup({
    playImpl: () => Promise.reject(rejection('NotSupportedError', 'formato inválido')),
    statuses: { [REC_ONE.src]: 200 },
  });
  backend.load(REC_ONE, 2);
  const result = await backend.play(2);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, AUDIO_ERROR_CODES.AUDIO_UNREADABLE);
  assert.notEqual(result.error.code, AUDIO_ERROR_CODES.AUDIO_FILE_MISSING);
  assert.deepEqual(fetchImpl.calls, [REC_ONE.src]);
  assert.equal(audios[0].paused, true, 'o elemento falhado é parado logo após o erro');
  assert.equal(audios[0].removedSrc, true, 'o elemento falhado é limpo logo após o erro');
  assert.equal(audios[0].listenerCount('ended'), 0);
  assert.equal(audios[0].listenerCount('error'), 0);
});

test('adaptador web: reprodução bloqueada (NotAllowedError) → PLAYBACK_BLOCKED sem sondar o ficheiro', async () => {
  const { backend, fetchImpl, audios } = setup({
    playImpl: () => Promise.reject(rejection('NotAllowedError', 'play() failed because the user did not interact')),
    statuses: { [REC_ONE.src]: 404 }, // se fosse sondado, daria MISSING; bloqueado não sonda
  });
  backend.load(REC_ONE, 3);
  const result = await backend.play(3);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, AUDIO_ERROR_CODES.PLAYBACK_BLOCKED);
  assert.equal(fetchImpl.calls.length, 0);
  assert.equal(audios[0].paused, true, 'o elemento bloqueado é limpo logo após o erro');
  assert.equal(audios[0].removedSrc, true);

  // Exceção síncrona do mesmo tipo também é classificada.
  const sync = setup({
    playImpl: () => { throw rejection('NotAllowedError', 'bloqueado'); },
    statuses: { [REC_ONE.src]: 200 },
  });
  sync.backend.load(REC_ONE, 4);
  const syncResult = await sync.backend.play(4);
  assert.equal(syncResult.error.code, AUDIO_ERROR_CODES.PLAYBACK_BLOCKED);
  assert.equal(sync.fetchImpl.calls.length, 0);
});

test('adaptador web: evento error do elemento distingue ficheiro em falta de ficheiro ilegível', async () => {
  const missing = setup({ statuses: { [REC_ONE.src]: 404 } });
  missing.backend.load(REC_ONE, 10);
  const missingAudio = missing.audios[0];
  missingAudio.error = { code: 4 }; // MEDIA_ERR_SRC_NOT_SUPPORTED
  missingAudio.emit('error');
  await flushMicrotasks(6);
  assert.equal(missing.events.length, 1);
  assert.equal(missing.events[0].type, 'error');
  assert.equal(missing.events[0].loadId, 10);
  assert.equal(missing.events[0].error.code, AUDIO_ERROR_CODES.AUDIO_FILE_MISSING);
  assert.equal(missingAudio.paused, true, 'o elemento com erro fica parado');
  assert.equal(missingAudio.removedSrc, true, 'o elemento com erro fica limpo');

  const unreadable = setup({ statuses: { [REC_ONE.src]: 200 } });
  unreadable.backend.load(REC_ONE, 20);
  const badAudio = unreadable.audios[0];
  badAudio.error = { code: 3 }; // MEDIA_ERR_DECODE
  badAudio.emit('error');
  await flushMicrotasks(6);
  assert.equal(unreadable.events.length, 1);
  assert.equal(unreadable.events[0].error.code, AUDIO_ERROR_CODES.AUDIO_UNREADABLE);

  // MEDIA_ERR_ABORTED (1) é uma paragem normal: não gera erro.
  const aborted = setup({ statuses: { [REC_ONE.src]: 200 } });
  aborted.backend.load(REC_ONE, 30);
  aborted.audios[0].error = { code: 1 };
  aborted.audios[0].emit('error');
  await flushMicrotasks(6);
  assert.equal(aborted.events.length, 0);
});

test('adaptador web: carregar outra gravação para e limpa a anterior; nunca há dois elementos ativos', async () => {
  let releaseFirst;
  const firstPlay = new Promise((resolve) => { releaseFirst = resolve; });
  const audios = [];
  const backend = createWebAudioBackend({
    audioFactory: () => {
      const audio = createFakeAudio({
        playImpl: () => (audios.length === 1 ? firstPlay : Promise.resolve()),
      });
      audios.push(audio);
      return audio;
    },
    fetchImpl: createFakeFetch(),
  });
  const events = [];
  backend.setEventHandler((event) => events.push(event));

  backend.load(REC_ONE, 100);
  const pending = backend.play(100);
  backend.load(REC_TWO, 101); // muda de gravação durante a preparação da primeira

  const first = audios[0];
  assert.equal(first.paused, true);
  assert.equal(first.removedSrc, true);
  assert.equal(first.listenerCount('ended'), 0);
  assert.equal(first.listenerCount('error'), 0);
  assert.equal(audios.length, 2);
  assert.equal(audios[1].src, REC_TWO.src);
  assert.equal(audios[1].playCalls, 0);

  releaseFirst();
  assert.deepEqual(await pending, { ok: false, aborted: true });
  assert.equal(first.playCalls, 1);

  // Um loadId antigo não toca no elemento novo.
  assert.deepEqual(await backend.play(100), { ok: false, aborted: true });
  assert.equal(audios[1].playCalls, 0);

  assert.deepEqual(await backend.play(101), { ok: true });
  assert.equal(audios[1].playCalls, 1);
  first.emit('ended');
  first.emit('error');
  await flushMicrotasks();
  assert.equal(events.length, 0, 'eventos do elemento antigo são ignorados');
});

test('adaptador web: stop durante uma reprodução pendente aborta-a sem erro nem eventos', async () => {
  let release;
  const pendingPromise = new Promise((resolve) => { release = resolve; });
  const { backend, audios, events } = setup({ playImpl: () => pendingPromise });
  backend.load(REC_ONE, 7);
  const pending = backend.play(7);
  backend.stop();
  assert.equal(audios[0].paused, true);
  release();
  assert.deepEqual(await pending, { ok: false, aborted: true });
  await flushMicrotasks();
  assert.equal(events.length, 0);

  // Depois de stop, play com o loadId antigo não faz nada.
  const stale = await backend.play(7);
  assert.deepEqual(stale, { ok: false, aborted: true });
  assert.equal(audios[0].playCalls, 1);
});
