export const AUDIO_ERROR_CODES = Object.freeze({
  RECORDING_NOT_IN_CATALOG: 'RECORDING_NOT_IN_CATALOG',
  AUDIO_FILE_MISSING: 'AUDIO_FILE_MISSING',
  AUDIO_UNREADABLE: 'AUDIO_UNREADABLE',
  PLAYBACK_BLOCKED: 'PLAYBACK_BLOCKED',
  PLAYBACK_FAILED: 'PLAYBACK_FAILED',
});

export const AUDIO_ERROR_MESSAGES = Object.freeze({
  [AUDIO_ERROR_CODES.RECORDING_NOT_IN_CATALOG]: 'Esta gravação não está registada no catálogo.',
  [AUDIO_ERROR_CODES.AUDIO_FILE_MISSING]: 'O ficheiro de áudio não foi encontrado.',
  [AUDIO_ERROR_CODES.AUDIO_UNREADABLE]: 'O ficheiro de áudio não pôde ser lido.',
  [AUDIO_ERROR_CODES.PLAYBACK_BLOCKED]: 'A reprodução foi bloqueada pelo browser.',
  [AUDIO_ERROR_CODES.PLAYBACK_FAILED]: 'Não foi possível reproduzir o áudio.',
});

export function audioError(code, detail = null) {
  return { code, message: AUDIO_ERROR_MESSAGES[code] ?? 'Erro de áudio desconhecido.', detail };
}
