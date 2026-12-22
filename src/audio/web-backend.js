/**
 * Adaptador de áudio para o browser (HTMLAudioElement local).
 * Usa um único elemento por tentativa; para e limpa o anterior antes de carregar outro.
 * Em caso de erro, faz uma leitura local do ficheiro para distinguir:
 *   - ficheiro em falta / indisponível offline;
 *   - ficheiro presente mas ilegível como áudio;
 *   - reprodução bloqueada pelo browser (NotAllowedError).
 * Nunca usa serviços externos, voz de sistema nem gravações alternativas.
 */
import { AUDIO_ERROR_CODES } from './errors.js';

const KNOWN_CODES = new Set(Object.values(AUDIO_ERROR_CODES));

function defaultAudioFactory() {
  if (typeof globalThis.Audio !== 'function') {
    const error = new Error('HTMLAudioElement não está disponível neste ambiente.');
    error.name = 'NotSupportedError';
    throw error;
  }
  const audio = new globalThis.Audio();
  audio.preload = 'none';
  return audio;
}

/**
 * @param {{
 *   audioFactory?: (src: string, recording: object) => object,
 *   fetchImpl?: (url: string, init?: object) => Promise<object>
 * }} [options]
 */
export function createWebAudioBackend(options = {}) {
  const audioFactory = options.audioFactory ?? defaultAudioFactory;
  const fetchImpl = options.fetchImpl ?? ((url, init) => globalThis.fetch(url, init));

  let eventHandler = () => {};
  let current = null;

  function setEventHandler(handler) {
    if (typeof handler !== 'function') throw new TypeError('setEventHandler precisa de uma função.');
    eventHandler = handler;
  }

  function cleanupCurrent() {
    const entry = current;
    current = null;
    if (!entry) return;
    try {
      entry.audio.removeEventListener('ended', entry.onEnded);
      entry.audio.removeEventListener('error', entry.onError);
    } catch {
      // elemento já libertado
    }
    try {
      entry.audio.pause();
    } catch {
      // sem problema
    }
    try {
      if (typeof entry.audio.removeAttribute === 'function') entry.audio.removeAttribute('src');
    } catch {
      // sem problema
    }
    try {
      if (typeof entry.audio.load === 'function') entry.audio.load();
    } catch {
      // sem problema
    }
  }

  function isCurrent(loadId) {
    return Boolean(current && current.loadId === loadId);
  }

  function failure(code, cause) {
    return {
      ok: false,
      error: {
        code,
        detail: cause?.message ?? cause?.name ?? null,
      },
    };
  }

  /**
   * Confirma se o ficheiro local existe. Só é chamado depois de uma falha de reprodução.
   * Não descarrega nada de outro servidor: usa exatamente o URL local do catálogo.
   */
  async function probeLocalFile(entry) {
    if (typeof fetchImpl !== 'function') return 'missing';
    try {
      const response = await fetchImpl(entry.entry.src, { method: 'GET' });
      return response && response.ok ? 'exists' : 'missing';
    } catch {
      return 'missing';
    }
  }

  function classifyFailure(entry, cause) {
    if (cause && cause.name === 'NotAllowedError') {
      return Promise.resolve(failure(AUDIO_ERROR_CODES.PLAYBACK_BLOCKED, cause));
    }
    if (cause && cause.name === 'AbortError') {
      return Promise.resolve({ ok: false, aborted: true });
    }
    if (cause && typeof cause.code === 'string' && KNOWN_CODES.has(cause.code)) {
      return Promise.resolve(failure(cause.code, cause));
    }
    if (!entry.failurePromise) {
      entry.failurePromise = probeLocalFile(entry).then((probe) => {
        const code = probe === 'missing' ? AUDIO_ERROR_CODES.AUDIO_FILE_MISSING : AUDIO_ERROR_CODES.AUDIO_UNREADABLE;
        return failure(code, cause);
      });
    }
    return entry.failurePromise;
  }

  /** Carrega uma nova fonte local. Não inicia reprodução. */
  function load(recording, loadId) {
    cleanupCurrent();
    if (!recording || typeof recording.src !== 'string' || recording.src.length === 0) {
      throw new TypeError('load precisa de uma gravação com "src".');
    }
    const audio = audioFactory(recording.src, recording);
    if (!audio || typeof audio.play !== 'function' || typeof audio.pause !== 'function' || typeof audio.addEventListener !== 'function') {
      throw new TypeError('audioFactory tem de devolver um elemento de áudio compatível.');
    }
    const entry = {
      audio,
      loadId,
      entry: recording,
      failurePromise: null,
      onEnded: null,
      onError: null,
    };

    entry.onEnded = () => {
      if (!isCurrent(loadId)) return;
      eventHandler({ type: 'ended', loadId });
    };
    entry.onError = () => {
      if (!isCurrent(loadId)) return;
      const mediaError = audio.error;
      if (mediaError && mediaError.code === 1) return; // MEDIA_ERR_ABORTED: paragem normal
      classifyFailure(entry, { name: 'MediaError', code: `MEDIA_ERR_${mediaError?.code ?? 0}` }).then((result) => {
        if (!isCurrent(loadId) || !result || result.aborted || result.ok) return;
        // As classificações usam códigos do domínio; nunca o pseudocódigo MEDIA_ERR_*.
        const typed = KNOWN_CODES.has(result.error?.code) ? result : failure(AUDIO_ERROR_CODES.PLAYBACK_FAILED);
        eventHandler({ type: 'error', loadId, error: typed.error });
        // Não deixa o elemento falhado carregado nem pendente entre tentativas.
        if (isCurrent(loadId)) cleanupCurrent();
      });
    };

    try {
      audio.preload = 'none';
      audio.addEventListener('ended', entry.onEnded);
      audio.addEventListener('error', entry.onError);
      audio.src = recording.src;
      if (typeof audio.load === 'function') audio.load();
    } catch (error) {
      cleanupCurrent();
      throw error;
    }
    current = entry;
  }

  /** Classifica uma falha de reprodução e limpa o elemento se a tentativa ainda for a atual. */
  function finishFailure(entry, loadId, cause) {
    if (!isCurrent(loadId)) return Promise.resolve({ ok: false, aborted: true });
    return classifyFailure(entry, cause).then((result) => {
      if (!isCurrent(loadId)) return { ok: false, aborted: true };
      if (result && result.ok === false && !result.aborted) cleanupCurrent();
      return result;
    });
  }

  /** Inicia a fonte carregada. Deve ser chamado dentro do gesto do utilizador. */
  function play(loadId) {
    if (!isCurrent(loadId)) return Promise.resolve({ ok: false, aborted: true });
    const entry = current;
    let result;
    try {
      result = entry.audio.play();
    } catch (error) {
      return finishFailure(entry, loadId, error);
    }
    return Promise.resolve(result).then(
      () => (isCurrent(loadId) ? { ok: true } : { ok: false, aborted: true }),
      (error) => finishFailure(entry, loadId, error),
    );
  }

  /** Para e limpa a fonte atual. Eventos e promessas antigos deixam de ter efeito. */
  function stop() {
    cleanupCurrent();
  }

  return { setEventHandler, load, play, stop };
}
