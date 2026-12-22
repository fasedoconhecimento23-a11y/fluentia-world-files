import { buildDeck } from '../src/engine.js';
import { createEmptyState, serializeState, validateStoredState, startSession, setPreferredDirection, setDraft, submitResponse, continueSession, endSession, sessionStats } from '../src/state.js';
import { createStorage } from '../src/storage.js';
import { exportState, createExportFile, parseImport, importAttempts } from '../src/portability.js';

export const WARNING_READ = 'Não foi possível ler os dados guardados. A revisão começa vazia.';
export const WARNING_CORRUPT = 'Os dados guardados estão inválidos ou são de uma versão não suportada. A revisão começa vazia.';
export const WARNING_SAVE = 'Não foi possível guardar neste dispositivo. A revisão continua em memória.';

export function createController({ deck, storage, now = () => Date.now(), newId = () => crypto.randomUUID() } = {}) {
  const resolvedDeck = deck ?? buildDeck([]);
  const resolvedStorage = storage ?? createStorage(null);
  let state = createEmptyState();
  let warning = null;
  let flash = null;

  // Load from storage
  const loaded = resolvedStorage.load();
  if (!loaded.ok) {
    if (loaded.found) {
      const validated = validateStoredState(JSON.parse(loaded.raw));
      if (validated.ok) {
        state = validated.state;
      } else {
        warning = WARNING_CORRUPT;
      }
    } else {
      warning = WARNING_READ;
    }
  } else if (loaded.found) {
    try {
      const validated = validateStoredState(JSON.parse(loaded.raw));
      if (validated.ok) state = validated.state;
      else warning = WARNING_CORRUPT;
    } catch {
      warning = WARNING_CORRUPT;
    }
  }

  function persist() {
    const result = resolvedStorage.save(serializeState(state));
    if (!result.ok) {
      warning = WARNING_SAVE;
      return false;
    }
    warning = null;
    return true;
  }

  function getView() {
    const dueCounts = {
      all: 0, 'en-pt': 0, 'pt-en': 0,
    };
    for (const d of ['all', 'en-pt', 'pt-en']) {
      dueCounts[d] = 0;
    }
    // Count due cards
    const nowMs = now();
    // Simple count
    let totalDue = 0;
    for (const card of resolvedDeck.cards) {
      const entry = state.progress[card.key];
      const isDueCard = entry == null || entry.dueAt == null || new Date(entry.dueAt).getTime() <= nowMs;
      if (isDueCard) {
        totalDue++;
        if (card.direction === 'en-pt') dueCounts['en-pt']++;
        else dueCounts['pt-en']++;
      }
    }
    dueCounts.all = totalDue;

    const mastered = resolvedDeck.cards.filter((c) => {
      const e = state.progress[c.key];
      return e != null && e.step >= 5;
    }).length;

    const session = state.session ? {
      id: state.session.id,
      direction: state.session.direction,
      directionLabel: state.session.direction === 'all' ? 'Mista' : (state.session.direction === 'en-pt' ? 'EN → PT' : 'PT → EN'),
      startedAt: state.session.startedAt,
      answered: sessionStats(state).answered,
      correct: sessionStats(state).correct,
      wrong: sessionStats(state).wrong,
      seenKeys: state.session.seenKeys,
      remaining: 0,
      remainingToAnswer: 0,
    } : null;

    let question = null;
    if (state.session?.current) {
      const card = resolvedDeck.byKey.get(state.session.current.key);
      if (card) {
        question = {
          key: card.key,
          senseId: card.senseId,
          direction: card.direction,
          directionLabel: card.direction === 'en-pt' ? 'EN → PT' : 'PT → EN',
          word: card.sense.word,
          term: card.direction === 'en-pt' ? card.sense.en : card.sense.pt,
          termLang: card.direction === 'en-pt' ? 'en' : 'pt',
          hint: card.direction === 'en-pt' ? card.sense.sense.pt : card.sense.sense.en,
          hintLang: card.direction === 'en-pt' ? 'pt' : 'en',
          instruction: card.direction === 'en-pt' ? 'Qual é a tradução em português?' : 'Qual é a palavra em inglês?',
        };
      }
    }

    let feedback = null;
    if (state.session?.current) {
      const attempt = state.attempts.find((a) => a.id === state.session.current.attemptId);
      if (attempt) {
        const card = resolvedDeck.byKey.get(state.session.current.key);
        if (card) {
          feedback = {
            attemptId: attempt.id,
            correct: attempt.correct,
            response: attempt.response,
            expected: card.direction === 'en-pt' ? card.sense.pt : card.sense.en,
            answerLang: card.direction === 'en-pt' ? 'pt' : 'en',
            explanation: card.sense.explanation,
            term: question?.term,
            termLang: question?.termLang,
            direction: card.direction,
            directionLabel: card.direction === 'en-pt' ? 'EN → PT' : 'PT → EN',
            master: attempt.stepAfter >= 5,
            stepAfter: attempt.stepAfter,
            dueAt: attempt.dueAtAfter,
            dueLabel: attempt.stepAfter >= 5 ? 'dominado' : 'próxima revisão',
          };
        }
      }
    }

    const screen = !state.session ? 'home' :
      (state.session.current === null ? 'summary' :
        (feedback ? 'feedback' : 'question'));

    return {
      screen,
      direction: state.preferences.direction,
      dueCounts,
      dueCount: totalDue,
      totalCards: resolvedDeck.cards.length,
      mastered,
      maxStep: 5,
      warning,
      flash,
      session,
      question,
      feedback,
      draft: state.session?.draft ?? '',
    };
  }

  function start() {
    const result = startSession(state, { deck: resolvedDeck, direction: state.preferences.direction, now: now(), createId: newId });
    if (result.ok) {
      state = result.state;
      persist();
    }
    return { ok: result.ok, started: result.started, reason: result.reason, saved: true };
  }

  function setDirection(direction) {
    if (state.session) return { ok: false, reason: 'SESSION_ACTIVE' };
    state = setPreferredDirection(state, direction);
    persist();
    return { ok: true };
  }

  function typeDraft(text) {
    const result = setDraft(state, text);
    state = result.state;
    if (result.changed) persist();
    return { ok: true, changed: result.changed, saved: result.changed };
  }

  function submitAnswer(response) {
    const result = submitResponse(state, resolvedDeck, { response, now: now() });
    if (result.ok) {
      state = result.state;
      persist();
    }
    return { ok: result.ok, applied: result.applied, duplicate: result.duplicate, attempt: result.attempt, correct: result.correct, saved: true };
  }

  function next() {
    const result = continueSession(state, resolvedDeck, { now: now(), createId: newId });
    if (result.ok) {
      state = result.state;
      persist();
    }
    return { ok: result.ok, advanced: result.advanced, finished: result.finished, saved: true, reason: result.reason };
  }

  function finish() {
    const result = endSession(state);
    state = result.state;
    persist();
    return { ok: true };
  }

  function exportData() {
    return createExportFile(state, { now: now() });
  }

  function importData(text) {
    const result = importAttempts(state, text);
    if (result.ok) {
      state = result.state;
      persist();
    }
    return { ok: result.ok, errors: result.errors, state: result.state, added: result.added, duplicates: result.duplicates, total: result.total, saved: result.ok };
  }

  return {
    get state() { return state; },
    get warning() { return warning; },
    get deck() { return resolvedDeck; },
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
