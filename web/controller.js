/**
 * FLUENTIA WORLD — Controlador da interface (sem DOM).
 * Liga o motor e o estado ao armazenamento e à portabilidade.
 * É este o ponto de ligação que a app deve usar.
 */

import {
  ALL_DIRECTIONS,
  DIRECTION_LABELS,
  MAX_STEP,
  countDue,
  dueQueue,
  getAnswer,
  getQuestion,
  isMastered,
  parseCanonicalIso,
  toMs,
} from '../src/engine.js';
import {
  continueSession,
  createEmptyState,
  endSession,
  serializeState,
  sessionStats,
  setDraft,
  setPreferredDirection,
  startSession,
  submitResponse,
  validateStoredState,
} from '../src/state.js';
import { createExportFile, importAttempts } from '../src/portability.js';

export const WARNING_READ =
  'Não foi possível ler os dados guardados neste dispositivo. Podes continuar, mas o progresso não será guardado.';
export const WARNING_CORRUPT =
  'Os dados guardados neste dispositivo não puderam ser lidos. A revisão começa do zero e o progresso não será guardado até o armazenamento funcionar.';
export const WARNING_SAVE =
  'Não foi possível guardar neste dispositivo. Podes continuar a revisar, mas o progresso desta sessão pode perder-se ao fechar ou atualizar a página.';

export const DEFAULT_DIRECTION = ALL_DIRECTIONS;

export function defaultIdGenerator() {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatUtc(iso) {
  const ms = parseCanonicalIso(iso);
  if (ms === null) return String(iso);
  return new Date(ms).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

function dueLabel(attempt, nowMs) {
  const dueMs = parseCanonicalIso(attempt.dueAtAfter);
  if (dueMs === null) return '';
  const diffMin = Math.round((dueMs - nowMs) / 60_000);
  if (!attempt.correct) {
    return 'Este cartão volta a ficar elegível dentro de 10 minutos, mas não reaparece nesta sessão.';
  }
  const days = Math.max(1, Math.round((dueMs - nowMs) / 86_400_000));
  const unit = days === 1 ? 'dia' : 'dias';
  return `Próxima revisão dentro de ${days} ${unit} (${formatUtc(attempt.dueAtAfter)}).`;
}

/**
 * Cria o controlador.
 * @param {object} options
 * @param {object} options.deck       Baralho criado com buildDeck().
 * @param {object} [options.storage]  Adaptador de createStorage(). Por omissão, deteta localStorage.
 * @param {() => number|Date|string} [options.now] Relógio injetável.
 * @param {() => string} [options.newId] Gerador de ids injetável.
 */
export function createController({ deck, storage, now = () => Date.now(), newId = defaultIdGenerator }) {
  if (!deck || !Array.isArray(deck.cards) || !(deck.byKey instanceof Map)) {
    throw new TypeError('createController precisa de um deck criado com buildDeck().');
  }
  const store = storage ?? null;
  const clock = () => toMs(now());

  let state;
  let warning = null;

  function loadInitial() {
    if (!store) {
      warning = WARNING_READ;
      return createEmptyState();
    }
    let loaded;
    try {
      loaded = store.load();
    } catch (error) {
      warning = WARNING_READ;
      return createEmptyState();
    }
    if (!loaded || !loaded.ok) {
      warning = WARNING_READ;
      return createEmptyState();
    }
    if (!loaded.found) return createEmptyState();
    let parsed;
    try {
      parsed = JSON.parse(loaded.raw);
    } catch {
      warning = WARNING_CORRUPT;
      return createEmptyState();
    }
    const check = validateStoredState(parsed);
    if (!check.ok) {
      warning = WARNING_CORRUPT;
      return createEmptyState();
    }
    return check.state;
  }

  state = loadInitial();

  function persist() {
    if (!store) {
      warning = WARNING_SAVE;
      return false;
    }
    let result;
    try {
      result = store.save(serializeState(state));
    } catch (error) {
      result = { ok: false, error: String(error) };
    }
    if (result && result.ok) {
      warning = null;
      return true;
    }
    warning = WARNING_SAVE;
    return false;
  }

  function questionFor(session) {
    const card = deck.byKey.get(session.current.key);
    if (!card) return null;
    return { card, question: getQuestion(card) };
  }

  function getView() {
    const nowMs = clock();
    const direction = state.preferences.direction;
    const dueCounts = {
      all: countDue(deck.cards, state.progress, nowMs, { direction: ALL_DIRECTIONS }),
      'en-pt': countDue(deck.cards, state.progress, nowMs, { direction: 'en-pt' }),
      'pt-en': countDue(deck.cards, state.progress, nowMs, { direction: 'pt-en' }),
    };
    const mastered = deck.cards.filter((card) => isMastered(state.progress[card.key])).length;
    const base = {
      direction,
      dueCounts,
      dueCount: dueCounts[direction] ?? 0,
      totalCards: deck.cards.length,
      mastered,
      maxStep: MAX_STEP,
      warning,
      flash: null,
    };
    const session = state.session;
    if (!session) {
      return { ...base, screen: 'home', session: null, question: null, feedback: null, draft: '' };
    }
    const stats = sessionStats(state);
    const seen = new Set(session.seenKeys);
    if (session.current) seen.add(session.current.key);
    const remainingAfterCurrent = countDue(deck.cards, state.progress, nowMs, {
      direction: session.direction,
      seenKeys: [...seen],
    });
    const sessionInfo = {
      id: session.id,
      direction: session.direction,
      directionLabel: session.direction === ALL_DIRECTIONS ? 'Mista' : DIRECTION_LABELS[session.direction],
      startedAt: session.startedAt,
      answered: stats.answered,
      correct: stats.correct,
      wrong: stats.wrong,
      seenKeys: [...session.seenKeys],
    };
    if (!session.current) {
      return {
        ...base,
        screen: 'summary',
        session: { ...sessionInfo, remaining: 0, remainingToAnswer: 0 },
        question: null,
        feedback: null,
        draft: '',
      };
    }
    const found = questionFor(session);
    const attempt = state.attempts.find((a) => a.id === session.current.attemptId) ?? null;
    const answeredCountForCurrent = attempt ? 1 : 0;
    const remainingToAnswer = remainingAfterCurrent + (answeredCountForCurrent ? 0 : 1);
    const sessionView = { ...sessionInfo, remaining: remainingAfterCurrent, remainingToAnswer };
    if (!found) {
      return { ...base, screen: 'missing-card', session: sessionView, question: null, feedback: null, draft: '' };
    }
    if (attempt) {
      const answer = getAnswer(found.card);
      return {
        ...base,
        screen: 'feedback',
        session: sessionView,
        question: found.question,
        feedback: {
          attemptId: attempt.id,
          correct: attempt.correct,
          response: attempt.response,
          expected: answer.answer,
          answerLang: answer.answerLang,
          explanation: answer.explanation,
          term: found.question.term,
          termLang: found.question.termLang,
          direction: found.question.direction,
          directionLabel: found.question.directionLabel,
          master: attempt.correct && attempt.stepAfter >= MAX_STEP,
          stepAfter: attempt.stepAfter,
          dueAt: attempt.dueAtAfter,
          dueLabel: dueLabel(attempt, nowMs),
        },
        draft: '',
      };
    }
    return {
      ...base,
      screen: 'question',
      session: sessionView,
      question: found.question,
      feedback: null,
      draft: session.draft,
    };
  }

  function start() {
    const result = startSession(state, {
      deck,
      direction: state.preferences.direction,
      now: clock(),
      createId: () => newId(),
    });
    if (!result.started) {
      return { ok: false, started: false, reason: result.reason, saved: true };
    }
    state = result.state;
    const saved = persist();
    return { ok: true, started: true, saved };
  }

  function setDirection(direction) {
    if (state.session) return { ok: false, reason: 'SESSION_ACTIVE', saved: true };
    let next;
    try {
      next = setPreferredDirection(state, direction);
    } catch (error) {
      return { ok: false, reason: 'BAD_DIRECTION', message: error.message, saved: true };
    }
    state = next;
    const saved = persist();
    return { ok: true, saved };
  }

  function typeDraft(text) {
    const result = setDraft(state, text);
    if (!result.changed) {
      return { ok: true, changed: false, saved: warning === null };
    }
    state = result.state;
    const saved = persist();
    return { ok: true, changed: true, saved };
  }

  function submitAnswer(response) {
    const text = typeof response === 'string' ? response : state.session?.draft ?? '';
    const result = submitResponse(state, deck, { response: text, now: clock() });
    if (!result.ok) {
      return { ...result, saved: warning === null };
    }
    state = result.state;
    const saved = result.applied ? persist() : warning === null;
    return { ...result, saved };
  }

  function next() {
    const result = continueSession(state, deck, {
      now: clock(),
      createId: () => newId(),
    });
    if (!result.advanced) {
      return { ...result, saved: warning === null };
    }
    state = result.state;
    const saved = persist();
    return { ...result, saved };
  }

  function finish() {
    const result = endSession(state);
    state = result.state;
    const saved = result.ended ? persist() : warning === null;
    return { ...result, saved };
  }

  function exportData() {
    return createExportFile(state, { now: clock() });
  }

  function importData(text) {
    const result = importAttempts(state, text);
    if (!result.ok) {
      return result;
    }
    state = result.state;
    const saved = persist();
    return { ...result, saved };
  }

  return {
    get state() {
      return state;
    },
    get warning() {
      return warning;
    },
    deck,
    getView,
    start,
    setDirection,
    typeDraft,
    submitAnswer,
    next,
    finish,
    exportData,
    importData,
  };
}
