import { audioError, AUDIO_ERROR_CODES } from './errors.js';
import { findRecording } from './catalog.js';

const DEFAULT_TIMEOUT_MS = 10_000;

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function withTimeout(promise, ms) {
  const deferred = createDeferred();
  const timer = setTimeout(() => deferred.reject(new Error('TIMEOUT')), ms);
  promise.then(
    (v) => { clearTimeout(timer); deferred.resolve(v); },
    (e) => { clearTimeout(timer); deferred.reject(e); },
  );
  return deferred.promise;
}

export function createAudioPlayer({ catalog, backend, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  let currentAudio = null;
  let currentRecordingId = null;
  let isPlaying = false;
  let playPromise = null;

  function stop() {
    if (currentAudio) {
      try { currentAudio.pause(); } catch { /* ignore */ }
      try { currentAudio.currentTime = 0; } catch { /* ignore */ }
      currentAudio = null;
    }
    isPlaying = false;
    playPromise = null;
    currentRecordingId = null;
  }

  async function play(recordingId) {
    // If already playing the same recording, ignore
    if (isPlaying && currentRecordingId === recordingId) {
      return { ok: true, playing: true, duplicate: true };
    }
    // Stop any current playback
    stop();

    const recording = findRecording(catalog, recordingId);
    if (!recording) {
      return { ok: false, playing: false, error: audioError(AUDIO_ERROR_CODES.RECORDING_NOT_IN_CATALOG) };
    }

    currentRecordingId = recordingId;
    let audio;
    try {
      audio = backend.createAudio(recording.path);
    } catch {
      stop();
      return { ok: false, playing: false, error: audioError(AUDIO_ERROR_CODES.AUDIO_UNREADABLE) };
    }
    currentAudio = audio;

    // Check if the file is loadable
    try {
      await withTimeout(
        new Promise((resolve, reject) => {
          const onCanPlay = () => { cleanup(); resolve(); };
          const onError = () => { cleanup(); reject(new Error('LOAD_ERROR')); };
          function cleanup() {
            audio.removeEventListener('canplaythrough', onCanPlay);
            audio.removeEventListener('error', onError);
          }
          audio.addEventListener('canplaythrough', onCanPlay, { once: true });
          audio.addEventListener('error', onError, { once: true });
          audio.load();
        }),
        timeoutMs,
      );
    } catch (err) {
      stop();
      if (err && err.message === 'TIMEOUT') {
        return { ok: false, playing: false, error: audioError(AUDIO_ERROR_CODES.AUDIO_UNREADABLE) };
      }
      // Determine if it's a missing file or unreadable
      const code = audio.error?.code === 4 ? AUDIO_ERROR_CODES.AUDIO_FILE_MISSING : AUDIO_ERROR_CODES.AUDIO_UNREADABLE;
      return { ok: false, playing: false, error: audioError(code) };
    }

    // Attempt playback
    try {
      isPlaying = true;
      playPromise = audio.play();
      await playPromise;
      return { ok: true, playing: true };
    } catch (err) {
      stop();
      const name = err && typeof err.name === 'string' ? err.name : '';
      if (name === 'NotAllowedError' || name === 'NotSupportedError') {
        return { ok: false, playing: false, error: audioError(AUDIO_ERROR_CODES.PLAYBACK_BLOCKED) };
      }
      return { ok: false, playing: false, error: audioError(AUDIO_ERROR_CODES.PLAYBACK_FAILED) };
    }
  }

  function ended() {
    isPlaying = false;
    playPromise = null;
  }

  function isCurrentlyPlaying() {
    return isPlaying;
  }

  function currentId() {
    return currentRecordingId;
  }

  return { play, stop, ended, isCurrentlyPlaying, currentId };
}
