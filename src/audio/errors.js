export const AUDIO_ERROR_CODES = Object.freeze({
  RECORDING_NOT_IN_CATALOG: 'RECORDING_NOT_IN_CATALOG',
  AUDIO_FILE_MISSING: 'AUDIO_FILE_MISSING',
  AUDIO_UNREADABLE: 'AUDIO_UNREADABLE',
  PLAYBACK_BLOCKED: 'PLAYBACK_BLOCKED',
  PLAYBACK_FAILED: 'PLAYBACK_FAILED',
});

export function createAudioError(code, context = {}) {
  const error = new Error(code);
  error.code = code;
  Object.assign(error, context);
  return error;
}

function normalizeFailure(failure, context = {}) {
  if (!failure) return createAudioError(AUDIO_ERROR_CODES.PLAYBACK_FAILED, context);
  if (typeof failure === 'string') {
    const code = AUDIO_ERROR_CODES[failure] ?? AUDIO_ERROR_CODES.PLAYBACK_FAILED;
    return createAudioError(code, context);
  }
  if (failure.code && AUDIO_ERROR_CODES[failure.code]) {
    return createAudioError(failure.code, { ...context, ...failure });
  }
  if (failure.name === 'NotAllowedError') {
    return createAudioError(AUDIO_ERROR_CODES.PLAYBACK_BLOCKED, { ...context, detail: failure.message });
  }
  if (failure.name === 'AbortError') {
    return { aborted: true };
  }
  return createAudioError(AUDIO_ERROR_CODES.PLAYBACK_FAILED, { ...context, detail: failure.message ?? failure.name ?? null });
}

export function normalizePlaybackFailure(failure, context = {}) {
  return normalizeFailure(failure, context);
}
