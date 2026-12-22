/**
 * FLUENTIA WORLD — Motor de revisão espaçada por aceção.
 * Módulo puro, sem dependências e sem estado global.
 * Todos os instantes são milissegundos desde a época UTC.
 */

export const DIRECTIONS = Object.freeze(['en-pt', 'pt-en']);
export const DIRECTION_LABELS = Object.freeze({ 'en-pt': 'EN → PT', 'pt-en': 'PT → EN' });
export const INTERVAL_DAYS = Object.freeze([1, 3, 7, 14, 30]);
export const DAY_MS = 86_400_000;
export const RELEARN_DELAY_MS = 10 * 60_000;
export const MAX_STEP = INTERVAL_DAYS.length;
export const ALL_DIRECTIONS = 'all';

const SENSE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const MAX_ID_LENGTH = 200;

/* ---------------------------------------------------------------- tempo */

export function toMs(value) {
  if (value instanceof Date) {
    const ms = value.getTime();
    if (Number.isFinite(ms)) return ms;
  } else if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  } else if (typeof value === 'string') {
    const ms = Date.parse(value);
    if (Number.isFinite(ms)) return ms;
  }
  throw new TypeError('Instante inválido. Usa Date, milissegundos ou texto ISO.');
}

export function toIso(value) {
  return new Date(toMs(value)).toISOString();
}

/** Devolve os ms se o texto for uma data UTC canónica (AAAA-MM-DDTHH:MM:SS.sssZ); senão null. */
export function parseCanonicalIso(value) {
  if (typeof value !== 'string') return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  try {
    if (new Date(ms).toISOString() !== value) return null;
  } catch {
    return null;
  }
  return ms;
}

/* ---------------------------------------------------------------- chaves */

export function assertDirection(direction) {
  if (!DIRECTIONS.includes(direction)) {
    throw new RangeError(`Direção inválida: ${String(direction)}. Usa "en-pt" ou "pt-en".`);
  }
}

export function assertSessionDirection(direction) {
  if (direction !== ALL_DIRECTIONS && !DIRECTIONS.includes(direction)) {
    throw new RangeError(`Direção inválida: ${String(direction)}. Usa "all", "en-pt" ou "pt-en".`);
  }
}

export function compareKeys(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function cardKey(senseId, direction) {
  if (typeof senseId !== 'string' || !SENSE_ID_RE.test(senseId)) {
    throw new TypeError(`ID de aceção inválido: ${String(senseId)}`);
  }
  assertDirection(direction);
  return `${senseId}:${direction}`;
}

export function parseCardKey(key) {
  if (typeof key !== 'string') return null;
  const sep = key.lastIndexOf(':');
  if (sep <= 0 || sep === key.length - 1) return null;
  const senseId = key.slice(0, sep);
  const direction = key.slice(sep + 1);
  if (!SENSE_ID_RE.test(senseId) || !DIRECTIONS.includes(direction)) return null;
  return { senseId, direction };
}

export function isValidCardKey(key) {
  return parseCardKey(key) !== null;
}

/* ---------------------------------------------------------------- baralho */

function requireText(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new TypeError(`${label} tem de ser texto não vazio.`);
  }
  return value.trim();
}

function optionalTextList(value, label) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string' || v.trim() === '')) {
    throw new TypeError(`${label} tem de ser uma lista de textos não vazios.`);
  }
  return value.map((v) => v.trim());
}

/**
 * Constrói um baralho a partir de aceções.
 * Cada aceção gera dois cartões: um por direção (EN→PT e PT→EN).
 */
export function buildDeck(senses) {
  if (!Array.isArray(senses) || senses.length === 0) {
    throw new TypeError('O baralho tem de ter pelo menos uma aceção.');
  }
  const ids = new Set();
  const normalized = [];
  const cards = [];
  const byKey = new Map();
  for (const raw of senses) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new TypeError('Aceção inválida.');
    }
    const id = requireText(raw.id, 'id');
    if (!SENSE_ID_RE.test(id)) throw new TypeError(`ID de aceção inválido: ${id}`);
    if (ids.has(id)) throw new TypeError(`ID de aceção duplicado: ${id}`);
    ids.add(id);
    const word = requireText(raw.word, `word (${id})`);
    const en = requireText(raw.en, `en (${id})`);
    const pt = requireText(raw.pt, `pt (${id})`);
    if (raw.sense === null || typeof raw.sense !== 'object' || Array.isArray(raw.sense)) {
      throw new TypeError(`sense (${id}) inválido.`);
    }
    const sense = Object.freeze({
      id,
      word,
      en,
      pt,
      sense: Object.freeze({
        en: requireText(raw.sense.en, `sense.en (${id})`),
        pt: requireText(raw.sense.pt, `sense.pt (${id})`),
      }),
      explanation: requireText(raw.explanation, `explanation (${id})`),
      acceptedEn: Object.freeze([en, ...optionalTextList(raw.acceptedEn, `acceptedEn (${id})`)]),
      acceptedPt: Object.freeze([pt, ...optionalTextList(raw.acceptedPt, `acceptedPt (${id})`)]),
    });
    normalized.push(sense);
    for (const direction of DIRECTIONS) {
      const key = cardKey(id, direction);
      const card = Object.freeze({ key, senseId: id, direction, sense });
      cards.push(card);
      byKey.set(key, card);
    }
  }
  return Object.freeze({
    senses: Object.freeze(normalized),
    cards: Object.freeze(cards),
    byKey,
  });
}

/** Vista pública da pergunta (sem resposta nem explicação). */
export function getQuestion(card) {
  const { sense, direction } = card;
  const enToPt = direction === 'en-pt';
  return Object.freeze({
    key: card.key,
    senseId: card.senseId,
    direction,
    directionLabel: DIRECTION_LABELS[direction],
    word: sense.word,
    term: enToPt ? sense.en : sense.pt,
    termLang: enToPt ? 'en' : 'pt',
    hint: enToPt ? sense.sense.pt : sense.sense.en,
    hintLang: enToPt ? 'pt' : 'en',
    instruction: enToPt
      ? 'Qual é a tradução em português para este sentido?'
      : 'Qual é a palavra em inglês para este sentido?',
  });
}

/** Vista da resposta e da explicação (só depois de responder). */
export function getAnswer(card) {
  const { sense, direction } = card;
  const enToPt = direction === 'en-pt';
  return Object.freeze({
    answer: enToPt ? sense.pt : sense.en,
    answerLang: enToPt ? 'pt' : 'en',
    explanation: sense.explanation,
  });
}

export function answerForSense(sense, direction) {
  assertDirection(direction);
  return direction === 'en-pt' ? sense.pt : sense.en;
}

/* ---------------------------------------------------------------- respostas */

export function normalizeAnswer(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function acceptedAnswers(sense, direction) {
  assertDirection(direction);
  const base = direction === 'en-pt' ? [sense.pt] : [sense.en];
  const extra = direction === 'en-pt' ? sense.acceptedPt : sense.acceptedEn;
  const list = [...base, ...(Array.isArray(extra) ? extra : [])];
  return [...new Set(list.map(normalizeAnswer).filter(Boolean))];
}

export function isCorrectAnswer(sense, direction, response) {
  const normalized = normalizeAnswer(response);
  if (normalized === '') return false;
  return acceptedAnswers(sense, direction).includes(normalized);
}

/* ---------------------------------------------------------------- agendamento */

export function intervalDaysForStep(step) {
  if (!Number.isInteger(step) || step < 1 || step > MAX_STEP) {
    throw new RangeError(`Degrau inválido: ${String(step)}`);
  }
  return INTERVAL_DAYS[step - 1];
}

export function intervalMsForStep(step) {
  return intervalDaysForStep(step) * DAY_MS;
}

/**
 * Prazo em ms. Cartão novo (sem estado ou dueAt null) não tem prazo: Infinity.
 * Assim, os cartões vencidos com prazo real vêm primeiro, ordenados pelo prazo;
 * os novos vêm depois, desempatados pela chave estável.
 */
export function dueMsOf(entry) {
  if (entry == null || entry.dueAt == null) return Infinity;
  const ms = Date.parse(entry.dueAt);
  return Number.isFinite(ms) ? ms : Infinity;
}

export function isDue(entry, now) {
  return entry == null || entry.dueAt == null || dueMsOf(entry) <= toMs(now);
}

export function isMastered(entry) {
  return entry != null && Number.isInteger(entry.step) && entry.step >= MAX_STEP;
}

export function stepOf(entry) {
  return entry != null && Number.isInteger(entry.step) && entry.step >= 0
    ? Math.min(entry.step, MAX_STEP)
    : 0;
}

/**
 * Próximo agendamento.
 * Acerto: avança um degrau (1, 3, 7, 14, 30 dias); no topo mantém 30 dias.
 * Erro: volta ao degrau 0 e vence 10 minutos depois.
 */
export function nextSchedule(previousEntry, correct, now) {
  const nowMs = toMs(now);
  if (correct) {
    const step = Math.min(stepOf(previousEntry) + 1, MAX_STEP);
    return {
      step,
      dueAt: new Date(nowMs + intervalMsForStep(step)).toISOString(),
      intervalDays: intervalDaysForStep(step),
    };
  }
  return {
    step: 0,
    dueAt: new Date(nowMs + RELEARN_DELAY_MS).toISOString(),
    intervalDays: 0,
  };
}

/**
 * Fila de cartões vencidos, ordenada pelo prazo e desempatada pela chave estável.
 * Exclui cartões já vistos na sessão (seenKeys) e respeita a direção.
 */
export function dueQueue(cards, progress, now, options = {}) {
  // dueMs: prazo real em ms; Infinity para cartões novos (vêm no fim, por chave).
  const { direction = ALL_DIRECTIONS, seenKeys = [] } = options;
  assertSessionDirection(direction);
  const nowMs = toMs(now);
  const seen = new Set(seenKeys || []);
  const queue = [];
  for (const card of cards) {
    if (direction !== ALL_DIRECTIONS && card.direction !== direction) continue;
    if (seen.has(card.key)) continue;
    const entry = progress ? progress[card.key] ?? null : null;
    if (!isDue(entry, nowMs)) continue;
    queue.push({
      key: card.key,
      card,
      dueMs: dueMsOf(entry),
      dueAt: entry?.dueAt ?? null,
      isNew: entry == null,
    });
  }
  queue.sort((a, b) => (a.dueMs < b.dueMs ? -1 : a.dueMs > b.dueMs ? 1 : compareKeys(a.key, b.key)));
  return queue;
}

export function countDue(cards, progress, now, options = {}) {
  return dueQueue(cards, progress, now, options).length;
}

/* ---------------------------------------------------------------- tentativas */

export function normalizeAttempt(raw) {
  return {
    id: raw.id,
    key: raw.key,
    direction: raw.direction,
    response: raw.response,
    correct: raw.correct,
    answeredAt: raw.answeredAt,
    stepAfter: raw.stepAfter,
    dueAtAfter: raw.dueAtAfter,
  };
}

/** Valida uma tentativa. Devolve uma lista de erros (vazia se válida). */
export function validateAttempt(raw) {
  const errors = [];
  const add = (path, message, code = 'INVALID_ATTEMPT') => errors.push({ code, path, message });
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    add('', 'A tentativa tem de ser um objeto.');
    return errors;
  }
  if (typeof raw.id !== 'string' || raw.id.length === 0 || raw.id.length > MAX_ID_LENGTH) {
    add('id', `O id da tentativa tem de ser texto não vazio (máx. ${MAX_ID_LENGTH} caracteres).`);
  }
  const parsedKey = parseCardKey(raw.key);
  if (!parsedKey) {
    add('key', 'A chave tem de ter o formato <id-da-aceção>:<en-pt|pt-en>.');
  }
  if (!DIRECTIONS.includes(raw.direction)) {
    add('direction', 'A direção tem de ser "en-pt" ou "pt-en".');
  } else if (parsedKey && raw.direction !== parsedKey.direction) {
    add('direction', 'A direção não corresponde à chave do cartão.');
  }
  if (typeof raw.response !== 'string') add('response', 'A resposta tem de ser texto.');
  if (typeof raw.correct !== 'boolean') add('correct', 'correct tem de ser booleano.');
  const answeredMs = parseCanonicalIso(raw.answeredAt);
  if (answeredMs === null) {
    add('answeredAt', 'answeredAt tem de ser uma data UTC no formato AAAA-MM-DDTHH:MM:SS.sssZ.');
  }
  const stepOk = Number.isInteger(raw.stepAfter) && raw.stepAfter >= 0 && raw.stepAfter <= MAX_STEP;
  if (!stepOk) add('stepAfter', `stepAfter tem de ser um inteiro entre 0 e ${MAX_STEP}.`);
  const dueMs = parseCanonicalIso(raw.dueAtAfter);
  if (dueMs === null) {
    add('dueAtAfter', 'dueAtAfter tem de ser uma data UTC no formato AAAA-MM-DDTHH:MM:SS.sssZ.');
  }
  if (answeredMs !== null && dueMs !== null && typeof raw.correct === 'boolean' && stepOk) {
    if (raw.correct) {
      if (raw.stepAfter < 1) {
        add('stepAfter', 'Um acerto tem de avançar pelo menos um intervalo (stepAfter >= 1).');
      } else if (dueMs - answeredMs !== intervalMsForStep(raw.stepAfter)) {
        add(
          'dueAtAfter',
          `Um acerto no degrau ${raw.stepAfter} tem de vencer ${intervalDaysForStep(raw.stepAfter)} dia(s) depois de answeredAt.`,
        );
      }
    } else {
      if (raw.stepAfter !== 0) add('stepAfter', 'Um erro volta ao início (stepAfter = 0).');
      if (dueMs - answeredMs !== RELEARN_DELAY_MS) {
        add('dueAtAfter', 'Um erro torna o cartão elegível 10 minutos depois de answeredAt.');
      }
    }
  }
  return errors;
}

/** Valida uma lista de tentativas e rejeita ids repetidos dentro da lista. */
export function validateAttemptList(raw, basePath = 'attempts') {
  const errors = [];
  if (!Array.isArray(raw)) {
    return {
      ok: false,
      errors: [{ code: 'INVALID_ATTEMPTS', path: basePath, message: 'attempts tem de ser uma lista.' }],
      attempts: [],
    };
  }
  const seen = new Map();
  const attempts = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    const itemErrors = validateAttempt(item);
    for (const e of itemErrors) {
      errors.push({ ...e, path: `${basePath}[${i}]${e.path ? `.${e.path}` : ''}` });
    }
    if (itemErrors.length === 0) {
      if (seen.has(item.id)) {
        errors.push({
          code: 'DUPLICATE_ATTEMPT_ID',
          path: `${basePath}[${i}].id`,
          message: `O id de tentativa "${item.id}" aparece mais de uma vez (também em ${basePath}[${seen.get(item.id)}]).`,
        });
      } else {
        seen.set(item.id, i);
      }
      attempts.push(normalizeAttempt(item));
    }
  }
  return { ok: errors.length === 0, errors, attempts };
}

export function compareAttempts(a, b) {
  const am = Date.parse(a.answeredAt);
  const bm = Date.parse(b.answeredAt);
  if (am !== bm) return am < bm ? -1 : 1;
  return compareKeys(a.id, b.id);
}

export function sortAttempts(attempts) {
  return [...attempts].sort(compareAttempts);
}

/**
 * Progresso por cartão derivado do histórico: a tentativa mais recente de cada
 * cartão (answeredAt, desempate por id) define step, dueAt e último resultado.
 */
export function buildProgress(attempts) {
  const progress = {};
  for (const attempt of sortAttempts(attempts)) {
    const parsed = parseCardKey(attempt.key);
    if (!parsed) continue;
    progress[attempt.key] = {
      key: attempt.key,
      senseId: parsed.senseId,
      direction: parsed.direction,
      step: attempt.stepAfter,
      dueAt: attempt.dueAtAfter,
      lastResult: attempt.correct ? 'correct' : 'wrong',
      lastReviewedAt: attempt.answeredAt,
      lastAttemptId: attempt.id,
    };
  }
  return progress;
}

/** Cria a tentativa resultante de uma resposta, sem a aplicar ao estado. */
export function makeAttempt(state, card, response, { now, attemptId }) {
  if (typeof attemptId !== 'string' || attemptId.length === 0 || attemptId.length > MAX_ID_LENGTH) {
    throw new TypeError('attemptId inválido.');
  }
  const nowMs = toMs(now);
  const previous = state?.progress?.[card.key] ?? null;
  const correct = isCorrectAnswer(card.sense, card.direction, response);
  const schedule = nextSchedule(previous, correct, nowMs);
  return {
    id: attemptId,
    key: card.key,
    direction: card.direction,
    response: typeof response === 'string' ? response : String(response ?? ''),
    correct,
    answeredAt: new Date(nowMs).toISOString(),
    stepAfter: schedule.step,
    dueAtAfter: schedule.dueAt,
  };
}

export function summarizeAttempts(attempts, keys = null) {
  const filter = keys ? new Set(keys) : null;
  let total = 0;
  let correct = 0;
  for (const attempt of attempts) {
    if (filter && !filter.has(attempt.key)) continue;
    total += 1;
    if (attempt.correct) correct += 1;
  }
  return { total, correct, wrong: total - correct };
}
