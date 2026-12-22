/**
 * Controlador da demonstração de audição (sem DOM).
 *
 * A pontuação e as tentativas existem SÓ nesta demonstração: servem para provar que
 * falhas de áudio, repetições e saltos não gastam tentativa nem perdem pontos.
 * O módulo `src/audio/` não conhece pontuação; na app real, a pontuação continua a
 * pertencer ao exercício existente (ver docs/audio-offline.md).
 */

export const DEMO_QUESTIONS = Object.freeze([
  {
    id: 'demo-q1',
    recordingId: 'demo-tone-high',
    prompt: 'Ouça o sinal e escolha a descrição que corresponde ao que ouviu.',
    options: [
      { id: 'one-high', text: 'Um sinal agudo' },
      { id: 'two-low', text: 'Dois sinais graves' },
      { id: 'three-rising', text: 'Três sinais crescentes' },
    ],
    correctOptionId: 'one-high',
    explanation: 'O primeiro som é um único sinal agudo.',
  },
  {
    id: 'demo-q2',
    recordingId: 'demo-tone-two-low',
    prompt: 'Ouça o sinal e escolha a descrição que corresponde ao que ouviu.',
    options: [
      { id: 'one-high', text: 'Um sinal agudo' },
      { id: 'two-low', text: 'Dois sinais graves' },
      { id: 'three-rising', text: 'Três sinais crescentes' },
    ],
    correctOptionId: 'two-low',
    explanation: 'O segundo som tem dois sinais graves separados por uma pausa curta.',
  },
  {
    id: 'demo-q3',
    recordingId: 'demo-tone-three-rising',
    prompt: 'Ouça o sinal e escolha a descrição que corresponde ao que ouviu.',
    options: [
      { id: 'one-high', text: 'Um sinal agudo' },
      { id: 'two-low', text: 'Dois sinais graves' },
      { id: 'three-rising', text: 'Três sinais crescentes' },
    ],
    correctOptionId: 'three-rising',
    explanation: 'O terceiro som tem três sinais, cada um mais agudo do que o anterior.',
  },
]);

export const DEMO_POINTS_PER_CORRECT = 10;

export function createDemoController({ player, questions = DEMO_QUESTIONS } = {}) {
  if (!player || typeof player.setQuestion !== 'function' || typeof player.play !== 'function' || typeof player.stop !== 'function' || typeof player.subscribe !== 'function' || typeof player.getState !== 'function') {
    throw new TypeError('createDemoController precisa de um leitor de áudio válido.');
  }
  if (!Array.isArray(questions) || questions.length === 0) {
    throw new TypeError('createDemoController precisa de pelo menos uma pergunta.');
  }
  const items = questions.map((question) => ({
    ...question,
    options: Array.isArray(question.options) ? question.options.map((option) => ({ ...option })) : [],
  }));

  let index = 0;
  let phase = 'idle'; // idle | listening | feedback | summary
  let selectedOptionId = null;
  let attempts = 0;
  let correct = 0;
  let skipped = 0;
  let points = 0;
  let flash = '';
  const listeners = new Set();

  player.subscribe(() => emit());

  function currentQuestion() {
    return phase === 'listening' || phase === 'feedback' ? items[index] : null;
  }

  function getState() {
    const audio = player.getState();
    const question = currentQuestion();
    return {
      started: phase !== 'idle',
      phase,
      index: question ? index : phase === 'summary' ? items.length - 1 : 0,
      total: items.length,
      question: question
        ? {
            id: question.id,
            recordingId: question.recordingId,
            prompt: question.prompt,
            options: question.options.map((option) => ({ ...option })),
          }
        : null,
      selectedOptionId,
      feedback:
        phase === 'feedback'
          ? {
              selectedOptionId,
              correctOptionId: question.correctOptionId,
              isCorrect: selectedOptionId === question.correctOptionId,
              explanation: question.explanation ?? '',
            }
          : null,
      canAnswer: phase === 'listening' && audio.hasPlayed,
      isLast: phase === 'summary' ? true : index === items.length - 1,
      audio,
      attempts,
      correct,
      skipped,
      points,
      flash,
    };
  }

  function emit() {
    const snap = getState();
    for (const listener of [...listeners]) listener(snap);
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('subscribe precisa de uma função.');
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function start() {
    index = 0;
    phase = 'listening';
    selectedOptionId = null;
    attempts = 0;
    correct = 0;
    skipped = 0;
    points = 0;
    flash = '';
    player.setQuestion(items[0]);
    emit();
    return getState();
  }

  /** Repete/tenta novamente o áudio. Nunca mexe em tentativas, pontos ou acertos. */
  function listen() {
    if (phase !== 'listening') {
      return { accepted: false, duplicate: false, reason: 'NOT_LISTENING', state: getState() };
    }
    if (flash) {
      flash = '';
      emit();
    }
    const result = player.play();
    return { ...result, state: getState() };
  }

  /** Responde à pergunta atual. Só é aceite depois de o áudio ter começado a tocar. */
  function answer(optionId) {
    if (phase !== 'listening') {
      return { accepted: false, reason: 'NOT_LISTENING', state: getState() };
    }
    const question = items[index];
    if (!question.options.some((option) => option.id === optionId)) {
      return { accepted: false, reason: 'INVALID_OPTION', state: getState() };
    }
    const audio = player.getState();
    if (!audio.hasPlayed) {
      return { accepted: false, reason: 'AUDIO_NOT_STARTED', state: getState() };
    }

    attempts += 1;
    const isCorrect = optionId === question.correctOptionId;
    if (isCorrect) {
      correct += 1;
      points += DEMO_POINTS_PER_CORRECT;
    }
    selectedOptionId = optionId;
    phase = 'feedback';
    flash = isCorrect ? 'Resposta certa.' : 'Resposta errada.';
    player.stop(); // não deixa o áudio continuar durante o feedback
    emit();
    return { accepted: true, correct: isCorrect, state: getState() };
  }

  /** Salta a pergunta atual. Não conta como acerto, não gasta tentativa e não tira pontos. */
  function skip() {
    if (phase !== 'listening') {
      return { accepted: false, reason: 'CANNOT_SKIP', state: getState() };
    }
    skipped += 1;
    flash = 'Pergunta saltada. Nenhuma tentativa gasta e nenhum ponto perdido.';
    advance();
    return { accepted: true, skipped: true, attempts, correct, points, state: getState() };
  }

  /** Avança depois de uma resposta. Repetir o toque não avança duas vezes. */
  function next() {
    if (phase !== 'feedback') {
      return { accepted: false, reason: 'NO_FEEDBACK', state: getState() };
    }
    flash = '';
    advance();
    return { accepted: true, state: getState() };
  }

  function advance() {
    const nextIndex = index + 1;
    selectedOptionId = null;
    if (nextIndex >= items.length) {
      phase = 'summary';
      player.setQuestion(null);
      if (!flash) flash = 'Demonstração concluída.';
      emit();
      return;
    }
    index = nextIndex;
    phase = 'listening';
    player.setQuestion(items[index]);
    emit();
  }

  return { start, listen, answer, skip, next, getState, subscribe };
}
