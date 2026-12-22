/**
 * Erros de áudio do módulo FLUENTIA WORLD (sem dependências).
 * Cada erro distingue a causa e garante saída segura: repetir e saltar nunca penalizam.
 */

export const AUDIO_ERROR_CODES = Object.freeze({
  RECORDING_NOT_IN_CATALOG: 'RECORDING_NOT_IN_CATALOG',
  AUDIO_FILE_MISSING: 'AUDIO_FILE_MISSING',
  AUDIO_UNREADABLE: 'AUDIO_UNREADABLE',
  PLAYBACK_BLOCKED: 'PLAYBACK_BLOCKED',
  PLAYBACK_FAILED: 'PLAYBACK_FAILED',
});

const KNOWN_CODES = new Set(Object.values(AUDIO_ERROR_CODES));

const MESSAGES = {
  RECORDING_NOT_IN_CATALOG: {
    title: 'Gravação não encontrada',
    message: ({ recordingId }) =>
      `A gravação «${recordingId ?? '(sem ID)'}» não existe no catálogo local. ` +
      'Pode saltar a pergunta sem gastar tentativa nem perder pontos.',
  },
  AUDIO_FILE_MISSING: {
    title: 'Ficheiro de áudio em falta',
    message: ({ file, recordingId }) =>
      `O ficheiro local${file ? ` «${file}»` : ''}${recordingId ? ` da gravação «${recordingId}»` : ''} não foi encontrado. ` +
      'Pode repetir ou saltar a pergunta sem gastar tentativa nem perder pontos.',
  },
  AUDIO_UNREADABLE: {
    title: 'Áudio ilegível',
    message: ({ file, recordingId }) =>
      `O ficheiro local${file ? ` «${file}»` : ''}${recordingId ? ` da gravação «${recordingId}»` : ''} existe, mas não foi possível lê-lo como áudio. ` +
      'Pode repetir ou saltar a pergunta sem gastar tentativa nem perder pontos.',
  },
  PLAYBACK_BLOCKED: {
    title: 'Reprodução bloqueada',
    message: () =>
      'O browser bloqueou a reprodução do áudio. Toque em «Ouvir» novamente para tentar outra vez; ' +
      'também pode saltar a pergunta sem gastar tentativa nem perder pontos.',
  },
  PLAYBACK_FAILED: {
    title: 'Não foi possível reproduzir',
    message: () =>
      'Não foi possível reproduzir o áudio desta pergunta. ' +
      'Pode repetir ou saltar a pergunta sem gastar tentativa nem perder pontos.',
  },
};

/**
 * Cria um erro de áudio apresentável. Nunca lança.
 * @param {string} code
 * @param {{ recordingId?: string|null, file?: string|null, questionId?: string|null }} [context]
 */
export function createAudioError(code, context = {}) {
  const key = KNOWN_CODES.has(code) ? code : AUDIO_ERROR_CODES.PLAYBACK_FAILED;
  const definition = MESSAGES[key];
  return {
    code: key,
    title: definition.title,
    message: definition.message(context),
    recordingId: context.recordingId ?? null,
    file: context.file ?? null,
    canRetry: key !== AUDIO_ERROR_CODES.RECORDING_NOT_IN_CATALOG,
    canSkip: true,
    penalty: 'none',
  };
}

/**
 * Normaliza uma falha devolvida pelo backend ou uma exceção do browser.
 * Devolve um erro de áudio ou `{ aborted: true }` quando a tentativa foi apenas interrompida.
 */
export function normalizePlaybackFailure(failure, context = {}) {
  if (failure && failure.aborted) return { aborted: true };
  const raw = failure && failure.error && failure.code === undefined ? failure.error : failure;
  if (!raw) return createAudioError(AUDIO_ERROR_CODES.PLAYBACK_FAILED, context);
  if (raw.aborted) return { aborted: true };

  const nestedCode = raw.error && typeof raw.error.code === 'string' ? raw.error.code : null;
  const code = typeof raw.code === 'string' ? raw.code : nestedCode;
  if (KNOWN_CODES.has(code)) return createAudioError(code, context);

  const name = raw.name ?? raw.error?.name;
  if (name === 'AbortError') return { aborted: true };
  if (name === 'NotAllowedError') return createAudioError(AUDIO_ERROR_CODES.PLAYBACK_BLOCKED, context);
  if (name === 'NotSupportedError') return createAudioError(AUDIO_ERROR_CODES.AUDIO_UNREADABLE, context);
  return createAudioError(AUDIO_ERROR_CODES.PLAYBACK_FAILED, context);
}
