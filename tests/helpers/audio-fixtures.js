/** Fixtures dos testes do módulo de áudio (sem dependências). */
import { AUDIO_ERROR_CODES } from '../../src/audio/errors.js';
import { createCatalog } from '../../src/audio/catalog.js';

export const TEST_BASE_URL = 'https://app.teste/audio/';

export function makeTestCatalog(baseUrl = TEST_BASE_URL) {
  return createCatalog(
    {
      format: 'fluentia-world.audio-catalog',
      formatVersion: 1,
      catalogId: 'teste',
      recordings: [
        { id: 'rec-one', file: 'sounds/one.wav', mime: 'audio/wav', title: 'Gravação um', durationMs: 700 },
        { id: 'rec-two', file: 'sounds/two.wav', mime: 'audio/wav', title: 'Gravação dois', durationMs: 800 },
        { id: 'rec-three', file: 'sounds/three.wav', mime: 'audio/wav', title: 'Gravação três', durationMs: 1100 },
      ],
    },
    { baseUrl },
  );
}

export const TEST_QUESTIONS = [
  { id: 'q1', recordingId: 'rec-one' },
  { id: 'q2', recordingId: 'rec-two' },
  { id: 'q3', recordingId: 'rec-three' },
];

/** Catálogo com os três IDs usados pela demonstração. */
export function makeDemoCatalog(baseUrl = TEST_BASE_URL) {
  return createCatalog(
    {
      format: 'fluentia-world.audio-catalog',
      formatVersion: 1,
      catalogId: 'teste-demo',
      recordings: [
        { id: 'demo-tone-high', file: 'sounds/tone-high.wav', mime: 'audio/wav', title: 'Sinal agudo' },
        { id: 'demo-tone-two-low', file: 'sounds/tone-two-low.wav', mime: 'audio/wav', title: 'Dois sinais graves' },
        { id: 'demo-tone-three-rising', file: 'sounds/tone-three-rising.wav', mime: 'audio/wav', title: 'Três sinais crescentes' },
      ],
    },
    { baseUrl },
  );
}

/** Deixa as promessas já resolvidas/agendadas executarem. */
export async function flushMicrotasks(times = 4) {
  for (let i = 0; i < times; i += 1) await Promise.resolve();
}

const OUTCOME_CODES = {
  blocked: AUDIO_ERROR_CODES.PLAYBACK_BLOCKED,
  missing: AUDIO_ERROR_CODES.AUDIO_FILE_MISSING,
  unreadable: AUDIO_ERROR_CODES.AUDIO_UNREADABLE,
  failed: AUDIO_ERROR_CODES.PLAYBACK_FAILED,
};

/**
 * Backend de áudio falso com contagem de reproduções simultâneas.
 * outcomes: recordingId -> 'ok' | 'blocked' | 'missing' | 'unreadable' | 'failed' | { code } | { aborted: true }
 * defer=true: play() fica pendente até resolvePlay()/failPlay()/stop().
 */
export function createFakeAudioBackend({ outcomes = {}, defer = false } = {}) {
  let handler = () => {};
  let loaded = null;
  let playing = null;
  let concurrent = 0;
  const pending = [];
  const log = {
    loads: [],
    plays: [],
    stops: 0,
    maxConcurrent: 0,
    endedEmits: 0,
    errorEmits: 0,
  };

  function normalizeOutcome(raw) {
    const value = raw ?? 'ok';
    if (value === 'ok' || (value && value.ok === true)) return { ok: true };
    if (value === 'aborted' || (value && value.aborted)) return { ok: false, aborted: true };
    if (typeof value === 'string' && OUTCOME_CODES[value]) {
      return { ok: false, error: { code: OUTCOME_CODES[value], detail: 'falha simulada' } };
    }
    if (value && typeof value === 'object' && typeof value.code === 'string') {
      return { ok: false, error: { code: value.code, detail: 'falha simulada' } };
    }
    return { ok: true };
  }

  function settle(item, override) {
    if (item.settled) return false;
    item.settled = true;
    const result = override ?? item.outcome;
    if (result.ok) {
      if (loaded && loaded.loadId === item.loadId) {
        playing = { loadId: item.loadId, recordingId: item.recordingId };
      }
      item.resolve({ ok: true });
      return true;
    }
    if (!result.aborted) concurrent = Math.max(0, concurrent - 1);
    item.resolve(result);
    return true;
  }

  function latestPending(loadId) {
    for (let i = pending.length - 1; i >= 0; i -= 1) {
      if (!pending[i].settled && (loadId === undefined || pending[i].loadId === loadId)) return pending[i];
    }
    return null;
  }

  const backend = {
    setEventHandler(fn) {
      if (typeof fn !== 'function') throw new TypeError('handler tem de ser função');
      handler = fn;
    },
    load(recording, loadId) {
      loaded = { recording, loadId };
      log.loads.push({ id: recording.id, src: recording.src, loadId });
    },
    play(loadId) {
      log.plays.push(loadId);
      concurrent += 1;
      if (concurrent > log.maxConcurrent) log.maxConcurrent = concurrent;
      const configured = loaded && loaded.loadId === loadId ? outcomes[loaded.recording?.id] ?? 'ok' : 'failed';
      const item = {
        loadId,
        recordingId: loaded?.recording?.id ?? null,
        outcome: normalizeOutcome(configured),
        resolve: null,
        settled: false,
      };
      const promise = new Promise((resolve) => {
        item.resolve = resolve;
      });
      pending.push(item);
      if (!defer) queueMicrotask(() => settle(item));
      return promise;
    },
    stop() {
      log.stops += 1;
      for (const item of pending) {
        if (!item.settled) {
          item.settled = true;
          item.resolve({ ok: false, aborted: true });
        }
      }
      loaded = null;
      playing = null;
      concurrent = 0;
    },
    /* controlos de teste */
    resolvePlay(loadId) {
      const item = latestPending(loadId);
      if (!item) throw new Error('Não há reprodução pendente para resolver.');
      return settle(item, { ok: true });
    },
    failPlay(code, loadId) {
      const item = latestPending(loadId);
      if (!item) throw new Error('Não há reprodução pendente para falhar.');
      return settle(item, { ok: false, error: { code, detail: 'falha simulada' } });
    },
    emitEnded(loadId) {
      const target = loadId ?? playing?.loadId;
      if (target === undefined) return;
      log.endedEmits += 1;
      playing = null;
      concurrent = 0;
      handler({ type: 'ended', loadId: target });
    },
    emitError(loadId, code = AUDIO_ERROR_CODES.AUDIO_UNREADABLE) {
      log.errorEmits += 1;
      concurrent = 0;
      playing = null;
      handler({ type: 'error', loadId, error: { code, detail: 'erro simulado' } });
    },
    get activeCount() {
      return playing ? 1 : 0;
    },
    get pendingCount() {
      return pending.filter((item) => !item.settled).length;
    },
    get playing() {
      return playing ? { ...playing } : null;
    },
    log,
  };
  return backend;
}

/** Elemento de áudio falso para testar o adaptador web em Node. */
export function createFakeAudio({ playImpl } = {}) {
  const listeners = new Map();
  const audio = {
    preload: '',
    src: '',
    error: null,
    paused: true,
    playCalls: 0,
    pauseCalls: 0,
    loadCalls: 0,
    removedSrc: false,
    play() {
      this.playCalls += 1;
      this.paused = false;
      if (typeof playImpl === 'function') return playImpl(this);
      return Promise.resolve();
    },
    pause() {
      this.pauseCalls += 1;
      this.paused = true;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    removeAttribute(name) {
      if (name === 'src') {
        this.src = '';
        this.removedSrc = true;
      }
    },
    load() {
      this.loadCalls += 1;
    },
    emit(type) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn({ type, target: this });
    },
    listenerCount(type) {
      return listeners.get(type)?.size ?? 0;
    },
  };
  return audio;
}

/** fetch falso para o adaptador web: statusByUrl[url] = 404 | 200 | 'throw'. */
export function createFakeFetch(statusByUrl = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    const value = statusByUrl[url] ?? 200;
    if (value === 'throw') throw new TypeError('Failed to fetch');
    return { ok: value >= 200 && value < 300, status: value };
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}
