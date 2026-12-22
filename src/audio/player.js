/**
 * Leitor de áudio local FLUENTIA WORLD — núcleo sem DOM e sem dependências.
 *
 * O backend de áudio é injetado. Contrato do backend:
 *   setEventHandler(fn)         recebe eventos { type: 'ended' | 'error', loadId, error? }
 *   load(recording, loadId)     prepara UMA fonte local; para qualquer reprodução anterior
 *   play(loadId)                inicia a fonte e devolve Promise<{ ok: true } | { ok: false, aborted?: true, error?: { code } }>
 *   stop()                      para tudo e invalida a fonte atual
 *
 * Garantias do núcleo:
 *  - nunca há duas reproduções ao mesmo tempo: toques repetidos enquanto o áudio prepara ou toca são ignorados;
 *  - mudar de pergunta para o áudio atual de imediato e ignora resultados atrasados da pergunta antiga;
 *  - falhas são distinguidas (gravação não catalogada, ficheiro em falta, áudio ilegível, reprodução bloqueada)
 *    e trazem mensagem útil com saída segura (repetir/saltar sem penalização);
 *  - o leitor não conhece pontuação, tentativas nem respostas.
 */
import { createAudioError, normalizePlaybackFailure, AUDIO_ERROR_CODES } from './errors.js';

function baseState() {
  return {
    status: 'empty', // empty | ready | starting | playing | ended | error
    question: null,
    recording: null,
    hasPlayed: false,
    error: null,
  };
}

/**
 * @param {{ catalog?: object, backend: object }} options
 */
export function createAudioPlayer({ catalog, backend } = {}) {
  if (!backend || typeof backend.load !== 'function' || typeof backend.play !== 'function' || typeof backend.stop !== 'function' || typeof backend.setEventHandler !== 'function') {
    throw new TypeError('createAudioPlayer precisa de um backend com setEventHandler, load, play e stop.');
  }

  const findRecording = (recordingId) => {
    if (!catalog || typeof catalog.find !== 'function') return null;
    return catalog.find(recordingId);
  };

  let state = baseState();
  let sequence = 0; // uma "geração" por pergunta ou tentativa de reprodução; invalida promessas e eventos antigos
  const listeners = new Set();

  function currentContext() {
    return {
      recordingId: state.recording?.id ?? state.question?.recordingId ?? null,
      file: state.recording?.file ?? null,
      questionId: state.question?.id ?? null,
    };
  }

  function snapshot() {
    const busy = state.status === 'starting' || state.status === 'playing';
    const hasRecording = Boolean(state.recording);
    return {
      status: state.status,
      question: state.question ? { ...state.question } : null,
      recording: state.recording ? { ...state.recording } : null,
      hasPlayed: state.hasPlayed,
      error: state.error ? { ...state.error } : null,
      isBusy: busy,
      isPlaying: state.status === 'playing',
      canPlay: Boolean(state.question) && hasRecording && !busy,
      canSkip: Boolean(state.question),
      canRetry: Boolean(state.question) && hasRecording && !busy,
    };
  }

  function emit() {
    const snap = snapshot();
    for (const listener of [...listeners]) listener(snap);
  }

  function setState(patch) {
    state = { ...state, ...patch };
    emit();
  }

  function applyPlayOutcome(attempt, outcome) {
    if (attempt !== sequence) return; // resultado atrasado de outra pergunta ou tentativa
    if (outcome.ok) {
      if (state.status === 'starting') {
        setState({ status: 'playing', hasPlayed: true, error: null });
      }
      return;
    }
    if (outcome.aborted) {
      if (state.status === 'starting') {
        setState({ status: state.hasPlayed ? 'ended' : 'ready', error: null });
      }
      return;
    }
    const normalized = normalizePlaybackFailure(outcome.failure, currentContext());
    if (normalized && normalized.aborted) {
      if (state.status === 'starting') {
        setState({ status: state.hasPlayed ? 'ended' : 'ready', error: null });
      }
      return;
    }
    setState({ status: 'error', error: normalized });
  }

  function handleBackendEvent(event) {
    if (!event || event.loadId !== sequence) return;
    if (event.type === 'ended') {
      if (state.status === 'playing' || state.status === 'starting') {
        setState({ status: 'ended', hasPlayed: true, error: null });
      }
      return;
    }
    if (event.type === 'error') {
      if (state.status !== 'starting' && state.status !== 'playing') return;
      const normalized = normalizePlaybackFailure(event.error ?? event, currentContext());
      if (normalized && normalized.aborted) return;
      setState({ status: 'error', error: normalized });
    }
  }

  backend.setEventHandler(handleBackendEvent);

  /**
   * Define a pergunta atual (ou `null` para sair do exercício).
   * Para imediatamente qualquer áudio anterior e nunca inicia reprodução automaticamente.
   */
  function setQuestion(question) {
    sequence += 1;
    try {
      backend.stop();
    } catch {
      // O stop é sempre tentado; uma falha do backend não pode prender o jogador.
    }

    if (!question) {
      const next = baseState();
      state = next;
      emit();
      return snapshot();
    }

    const nextQuestion = {
      id: typeof question.id === 'string' ? question.id : null,
      recordingId: typeof question.recordingId === 'string' ? question.recordingId : null,
    };
    const entry = findRecording(nextQuestion.recordingId);

    if (!entry) {
      const error = createAudioError(AUDIO_ERROR_CODES.RECORDING_NOT_IN_CATALOG, {
        recordingId: nextQuestion.recordingId,
        questionId: nextQuestion.id,
      });
      state = {
        status: 'error',
        question: nextQuestion,
        recording: null,
        hasPlayed: false,
        error,
      };
      emit();
      return snapshot();
    }

    const recording = {
      id: entry.id,
      file: entry.file,
      src: entry.src,
      mime: entry.mime ?? null,
      title: entry.title ?? entry.id,
      durationMs: entry.durationMs ?? null,
    };
    state = {
      status: 'ready',
      question: nextQuestion,
      recording,
      hasPlayed: false,
      error: null,
    };
    emit();
    return snapshot();
  }

  /**
   * Inicia (ou tenta novamente) a gravação da pergunta atual.
   * Deve ser chamado diretamente num gesto do utilizador (toque/clique).
   * Devolve imediatamente `{ accepted, duplicate, reason?, state }`; o resultado real chega por `subscribe`.
   */
  function play() {
    if (!state.question) {
      return { accepted: false, duplicate: false, reason: 'NO_QUESTION', state: snapshot() };
    }
    if (state.status === 'starting' || state.status === 'playing') {
      // Toque repetido: não cria segunda reprodução nem fila.
      return { accepted: false, duplicate: true, reason: 'ALREADY_ACTIVE', state: snapshot() };
    }
    if (!state.recording) {
      const error = state.error ?? createAudioError(AUDIO_ERROR_CODES.RECORDING_NOT_IN_CATALOG, currentContext());
      return { accepted: false, duplicate: false, reason: 'NO_RECORDING', error, state: snapshot() };
    }

    const attempt = (sequence += 1);
    const recording = { ...state.recording };
    setState({ status: 'starting', error: null });

    let backendResult;
    try {
      backend.stop(); // garante silêncio antes de carregar a nova tentativa
      backend.load(recording, attempt);
      backendResult = backend.play(attempt);
    } catch (error) {
      applyPlayOutcome(attempt, { failure: error });
      return { accepted: true, duplicate: false, state: snapshot() };
    }

    Promise.resolve(backendResult).then(
      (result) => {
        if (result && result.ok === false) {
          applyPlayOutcome(attempt, result.aborted ? { aborted: true } : { failure: result.error ?? result });
        } else {
          applyPlayOutcome(attempt, { ok: true });
        }
      },
      (error) => {
        if (error && error.name === 'AbortError') applyPlayOutcome(attempt, { aborted: true });
        else applyPlayOutcome(attempt, { failure: error });
      },
    );

    return { accepted: true, duplicate: false, state: snapshot() };
  }

  /** Para o áudio atual sem mudar de pergunta. Não conta como erro nem como resposta. */
  function stop() {
    sequence += 1;
    try {
      backend.stop();
    } catch {
      // parar é sempre seguro
    }
    if (state.question && (state.status === 'starting' || state.status === 'playing')) {
      setState({ status: state.hasPlayed ? 'ended' : 'ready', error: null });
    }
    return snapshot();
  }

  function getState() {
    return snapshot();
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('subscribe precisa de uma função.');
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return { setQuestion, play, stop, getState, subscribe };
}
