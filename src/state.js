/**
 * FLUENTIA WORLD — Estado da revisão: tentativas, progresso derivado,
 * sessão, rascunho e preferências. Funções puras: recebem estado, devolvem estado.
 */

import {
  ALL_DIRECTIONS,
  DIRECTIONS,
  buildProgress,
  dueQueue,
  isValidCardKey,
  makeAttempt,
  parseCanonicalIso,
  sortAttempts,
  toIso,
  toMs,
  validateAttemptList,
} from './engine.js';

export const STATE_VERSION = 1;

export function createEmptyState() {
  return {
    stateVersion: STATE_VERSION,
    attempts: [],
    progress: {},
    session: null,
    preferences: { direction: ALL_DIRECTIONS },
  };
}

function cloneSession(session) {
  return {
    id: session.id,
    direction: session.direction,
    startedAt: session.startedAt,
    seenKeys: [...session.seenKeys],
    current: session.current ? { ...session.current } : null,
    draft: session.draft,
    answeredAttemptIds: [...session.answeredAttemptIds],
  };
}

/** Objeto pronto para JSON.stringify: inclui o progresso derivado. */
export function serializeState(state) {
  return {
    stateVersion: STATE_VERSION,
    attempts: sortAttempts(state.attempts),
    progress: buildProgress(state.attempts),
    session: state.session ? cloneSession(state.session) : null,
    preferences: { direction: state.preferences?.direction ?? ALL_DIRECTIONS },
  };
}

/* ---------------------------------------------------------------- validação */

function validateSession(raw) {
  const errors = [];
  const add = (path, message, code = 'INVALID_SESSION') =>
    errors.push({ code, path: `session.${path}`, message });
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    add('', 'A sessão tem de ser um objeto.');
    return { ok: false, errors, session: null };
  }
  if (typeof raw.id !== 'string' || raw.id.length === 0 || raw.id.length > 200) {
    add('id', 'A sessão precisa de um id em texto.');
  }
  if (raw.direction !== ALL_DIRECTIONS && !DIRECTIONS.includes(raw.direction)) {
    add('direction', 'A direção da sessão tem de ser "all", "en-pt" ou "pt-en".');
  }
  if (parseCanonicalIso(raw.startedAt) === null) {
    add('startedAt', 'startedAt tem de ser uma data UTC no formato AAAA-MM-DDTHH:MM:SS.sssZ.');
  }
  const seenKeys = raw.seenKeys;
  if (!Array.isArray(seenKeys) || seenKeys.some((k) => !isValidCardKey(k))) {
    add('seenKeys', 'seenKeys tem de ser uma lista de chaves de cartão válidas.');
  } else if (new Set(seenKeys).size !== seenKeys.length) {
    add('seenKeys', 'seenKeys não pode ter chaves repetidas.');
  }
  if (typeof raw.draft !== 'string') add('draft', 'O rascunho tem de ser texto.');
  if (raw.draft !== undefined && typeof raw.draft === 'string' && raw.draft.length > 5000) {
    add('draft', 'O rascunho é demasiado longo (máx. 5000 caracteres).');
  }
  const answered = raw.answeredAttemptIds;
  if (!Array.isArray(answered) || answered.some((id) => typeof id !== 'string' || id.length === 0)) {
    add('answeredAttemptIds', 'answeredAttemptIds tem de ser uma lista de ids.');
  } else if (new Set(answered).size !== answered.length) {
    add('answeredAttemptIds', 'answeredAttemptIds não pode ter ids repetidos.');
  }
  let current = null;
  if (raw.current !== null && raw.current !== undefined) {
    const c = raw.current;
    if (c === null || typeof c !== 'object' || Array.isArray(c)) {
      add('current', 'current tem de ser um objeto ou null.');
    } else {
      if (!isValidCardKey(c.key)) add('current.key', 'current.key tem de ser uma chave de cartão válida.');
      if (typeof c.attemptId !== 'string' || c.attemptId.length === 0 || c.attemptId.length > 200) {
        add('current.attemptId', 'current.attemptId tem de ser texto não vazio.');
      }
      if (parseCanonicalIso(c.shownAt) === null) {
        add('current.shownAt', 'current.shownAt tem de ser uma data UTC canónica.');
      }
      if (isValidCardKey(c.key) && Array.isArray(seenKeys) && !seenKeys.includes(c.key)) {
        add('current.key', 'A pergunta em curso tem de estar em seenKeys.');
      }
      if (errors.length === 0) current = { key: c.key, attemptId: c.attemptId, shownAt: c.shownAt };
    }
  }
  if (errors.length > 0) return { ok: false, errors, session: null };
  return {
    ok: true,
    errors: [],
    session: {
      id: raw.id,
      direction: raw.direction,
      startedAt: raw.startedAt,
      seenKeys: [...seenKeys],
      current,
      draft: raw.draft ?? '',
      answeredAttemptIds: [...answered],
    },
  };
}

/**
 * Valida um estado guardado localmente. O progresso é sempre recalculado
 * a partir das tentativas; o campo progress guardado é ignorado.
 */
export function validateStoredState(raw) {
  const errors = [];
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ok: false,
      errors: [{ code: 'INVALID_STATE', path: '', message: 'O estado guardado tem de ser um objeto.' }],
      state: null,
    };
  }
  if (raw.stateVersion !== STATE_VERSION) {
    errors.push({
      code: 'UNSUPPORTED_STATE_VERSION',
      path: 'stateVersion',
      message: `Versão de estado não suportada: ${JSON.stringify(raw.stateVersion)}. Este módulo lê a versão ${STATE_VERSION}.`,
    });
  }
  const list = validateAttemptList(raw.attempts);
  if (!list.ok) errors.push(...list.errors);
  let direction = ALL_DIRECTIONS;
  if (raw.preferences !== undefined) {
    if (raw.preferences === null || typeof raw.preferences !== 'object' || Array.isArray(raw.preferences)) {
      errors.push({ code: 'INVALID_PREFERENCES', path: 'preferences', message: 'preferences tem de ser um objeto.' });
    } else {
      const d = raw.preferences.direction;
      if (d !== ALL_DIRECTIONS && !DIRECTIONS.includes(d)) {
        errors.push({ code: 'INVALID_DIRECTION', path: 'preferences.direction', message: 'Direção inválida nas preferências.' });
      } else {
        direction = d;
      }
    }
  }
  let session = null;
  if (raw.session !== undefined && raw.session !== null) {
    const result = validateSession(raw.session);
    if (!result.ok) errors.push(...result.errors);
    else session = result.session;
  }
  if (errors.length > 0) return { ok: false, errors, state: null };
  const attempts = sortAttempts(list.attempts);
  return {
    ok: true,
    errors: [],
    state: {
      stateVersion: STATE_VERSION,
      attempts,
      progress: buildProgress(attempts),
      session,
      preferences: { direction },
    },
  };
}

/* ---------------------------------------------------------------- tentativas */

/**
 * Aplica uma tentativa ao estado. Idempotente: se o id já existir, não altera
 * nada e devolve applied: false.
 */
export function applyAttempt(state, attempt) {
  const errors = validateAttemptList([attempt]);
  if (!errors.ok) {
    throw new TypeError(`Tentativa inválida: ${errors.errors.map((e) => e.message).join(' ')}`);
  }
  if (state.attempts.some((a) => a.id === attempt.id)) {
    return { state, applied: false, duplicate: true };
  }
  const attempts = sortAttempts([...state.attempts, attempt]);
  return {
    state: { ...state, attempts, progress: buildProgress(attempts) },
    applied: true,
    duplicate: false,
  };
}

/* ---------------------------------------------------------------- sessão */

function freshAttemptId(createId, existingIds) {
  for (let i = 0; i < 10; i += 1) {
    const id = createId();
    if (typeof id === 'string' && id.length > 0 && !existingIds.has(id)) return id;
  }
  throw new Error('Não foi possível gerar um id de tentativa único.');
}

function usedIds(state) {
  const ids = new Set(state.attempts.map((a) => a.id));
  if (state.session?.current) ids.add(state.session.current.attemptId);
  return ids;
}

/** Inicia uma sessão e escolhe a primeira pergunta. */
export function startSession(state, { deck, direction, now, createId }) {
  const dir = direction ?? state.preferences.direction;
  if (dir !== ALL_DIRECTIONS && !DIRECTIONS.includes(dir)) {
    return { ok: false, started: false, reason: 'BAD_DIRECTION', state };
  }
  if (state.session && state.session.current) {
    return { ok: false, started: false, reason: 'SESSION_ACTIVE', state };
  }
  const nowMs = toMs(now);
  const queue = dueQueue(deck.cards, state.progress, nowMs, { direction: dir });
  if (queue.length === 0) {
    return { ok: false, started: false, reason: 'NO_CARDS', state };
  }
  const firstKey = queue[0].key;
  const attemptId = freshAttemptId(createId, new Set(state.attempts.map((a) => a.id)));
  const session = {
    id: freshSessionId(createId, state),
    direction: dir,
    startedAt: toIso(nowMs),
    seenKeys: [firstKey],
    current: { key: firstKey, attemptId, shownAt: toIso(nowMs) },
    draft: '',
    answeredAttemptIds: [],
  };
  return {
    ok: true,
    started: true,
    state: { ...state, session, preferences: { ...state.preferences, direction: dir } },
  };
}

function freshSessionId(createId, state) {
  const used = new Set(state.attempts.map((a) => a.id));
  if (state.session) used.add(state.session.id);
  for (let i = 0; i < 10; i += 1) {
    const id = `s-${createId()}`;
    if (!used.has(id)) return id;
  }
  return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function setPreferredDirection(state, direction) {
  if (direction !== ALL_DIRECTIONS && !DIRECTIONS.includes(direction)) {
    throw new RangeError(`Direção inválida: ${String(direction)}`);
  }
  return { ...state, preferences: { ...state.preferences, direction } };
}

/** Atualiza o rascunho da pergunta em curso. */
export function setDraft(state, text) {
  const session = state.session;
  if (!session || !session.current) return { state, changed: false };
  if (state.attempts.some((a) => a.id === session.current.attemptId)) {
    return { state, changed: false };
  }
  const draft = String(text ?? '').slice(0, 5000);
  if (draft === session.draft) return { state, changed: false };
  return { state: { ...state, session: { ...session, draft } }, changed: true };
}

/**
 * Submete a resposta à pergunta em curso.
 * Idempotente por current.attemptId: uma segunda submissão (duplo toque,
 * retoma depois de guardar) devolve duplicate: true e não conta outra vez.
 */
export function submitResponse(state, deck, { response, now }) {
  const session = state.session;
  if (!session || !session.current) {
    return { ok: false, applied: false, duplicate: false, reason: 'NO_QUESTION', state };
  }
  const existing = state.attempts.find((a) => a.id === session.current.attemptId);
  if (existing) {
    return {
      ok: true,
      applied: false,
      duplicate: true,
      reason: 'ALREADY_ANSWERED',
      state,
      attempt: existing,
      correct: existing.correct,
    };
  }
  const card = deck.byKey.get(session.current.key);
  if (!card) {
    return { ok: false, applied: false, duplicate: false, reason: 'CARD_NOT_FOUND', state };
  }
  const text = typeof response === 'string' ? response : String(response ?? '');
  const attempt = makeAttempt(state, card, text, { now, attemptId: session.current.attemptId });
  const applied = applyAttempt(state, attempt);
  if (!applied.applied) {
    return { ok: true, applied: false, duplicate: true, state, attempt: applied.state.attempts.find((a) => a.id === attempt.id), correct: attempt.correct };
  }
  const next = {
    ...applied.state,
    session: {
      ...session,
      draft: '',
      answeredAttemptIds: [...session.answeredAttemptIds, attempt.id],
    },
  };
  return { ok: true, applied: true, duplicate: false, state: next, attempt, correct: attempt.correct };
}

/**
 * Avança para a próxima pergunta depois de a atual estar respondida.
 * Se a atual não estiver respondida, não avança. Sem cartões elegíveis, a
 * sessão fica concluída (current: null, mantendo o resumo).
 */
export function continueSession(state, deck, { now, createId }) {
  const session = state.session;
  if (!session || !session.current) {
    return { ok: false, advanced: false, reason: 'NO_QUESTION', state };
  }
  const answered = state.attempts.some((a) => a.id === session.current.attemptId);
  if (!answered) {
    return { ok: false, advanced: false, reason: 'UNANSWERED', state };
  }
  const nowMs = toMs(now);
  const seen = new Set(session.seenKeys);
  seen.add(session.current.key);
  const queue = dueQueue(deck.cards, state.progress, nowMs, { direction: session.direction, seenKeys: seen });
  if (queue.length === 0) {
    return {
      ok: true,
      advanced: true,
      finished: true,
      state: { ...state, session: { ...session, current: null, draft: '', seenKeys: [...seen] } },
    };
  }
  const nextKey = queue[0].key;
  const attemptId = freshAttemptId(createId, usedIds(state));
  const next = {
    ...session,
    seenKeys: [...seen, nextKey],
    current: { key: nextKey, attemptId, shownAt: toIso(nowMs) },
    draft: '',
  };
  return { ok: true, advanced: true, finished: false, state: { ...state, session: next } };
}

/** Termina a sessão atual (volta ao início). O progresso mantém-se. */
export function endSession(state) {
  if (!state.session) return { state, ended: false };
  return { state: { ...state, session: null }, ended: true };
}

/* ---------------------------------------------------------------- resumos */

export function sessionStats(state) {
  const byId = new Map(state.attempts.map((a) => [a.id, a]));
  const ids = new Set(state.session?.answeredAttemptIds ?? []);
  // Uma tentativa importada pode corresponder à pergunta em curso sem estar
  // registada em answeredAttemptIds; conta na mesma (uma só vez, pelo id).
  const currentId = state.session?.current?.attemptId;
  if (currentId && byId.has(currentId)) ids.add(currentId);
  let answered = 0;
  let correct = 0;
  for (const id of ids) {
    const attempt = byId.get(id);
    if (!attempt) continue;
    answered += 1;
    if (attempt.correct) correct += 1;
  }
  return { answered, correct, wrong: answered - correct };
}
