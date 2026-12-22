/**
 * FLUENTIA WORLD — Exportação e importação do progresso em JSON.
 * A importação valida o ficheiro por inteiro antes de alterar o estado.
 */

import {
  ALL_DIRECTIONS,
  buildProgress,
  normalizeAttempt,
  sortAttempts,
  toIso,
  toMs,
  validateAttemptList,
} from './engine.js';

export const EXPORT_FORMAT = 'fluentia-world.review';
export const EXPORT_FORMAT_VERSION = 1;
const SUPPORTED_VERSIONS = Object.freeze([EXPORT_FORMAT_VERSION]);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Instantâneo exportável do progresso (as tentativas são a fonte de verdade). */
export function exportState(state, { now = Date.now() } = {}) {
  const nowMs = toMs(now);
  return {
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_FORMAT_VERSION,
    exportedAt: toIso(nowMs),
    attempts: sortAttempts(state.attempts).map(normalizeAttempt),
  };
}

/** Nome de ficheiro e texto JSON prontos a descarregar. */
export function createExportFile(state, { now = Date.now() } = {}) {
  const nowMs = toMs(now);
  const payload = exportState(state, { now: nowMs });
  const stamp = new Date(nowMs).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  return {
    filename: `fluentia-world-progresso-${stamp}.json`,
    json: `${JSON.stringify(payload, null, 2)}\n`,
    payload,
  };
}

/**
 * Valida um objeto exportado por inteiro.
 * Devolve { ok: true, attempts } ou { ok: false, errors: [{ code, path, message }] }.
 */
export function validateExportPayload(raw) {
  const errors = [];
  if (!isPlainObject(raw)) {
    return {
      ok: false,
      errors: [{ code: 'INVALID_DOCUMENT', path: '', message: 'O ficheiro tem de conter um objeto JSON.' }],
      attempts: [],
    };
  }
  if (raw.format !== EXPORT_FORMAT) {
    errors.push({
      code: 'INVALID_FORMAT',
      path: 'format',
      message: `Formato desconhecido. Esperado: "${EXPORT_FORMAT}".`,
    });
  }
  if (!Object.prototype.hasOwnProperty.call(raw, 'formatVersion')) {
    errors.push({ code: 'MISSING_VERSION', path: 'formatVersion', message: 'Falta a versão de formato.' });
  } else if (!Number.isInteger(raw.formatVersion)) {
    errors.push({ code: 'INVALID_VERSION', path: 'formatVersion', message: 'A versão de formato tem de ser um número inteiro.' });
  } else if (!SUPPORTED_VERSIONS.includes(raw.formatVersion)) {
    errors.push({
      code: 'UNSUPPORTED_VERSION',
      path: 'formatVersion',
      message: `Versão de formato ${raw.formatVersion} não suportada. Este módulo lê a versão ${EXPORT_FORMAT_VERSION}.`,
    });
  }
  if (raw.exportedAt !== undefined) {
    const ms = typeof raw.exportedAt === 'string' ? Date.parse(raw.exportedAt) : NaN;
    if (!Number.isFinite(ms)) {
      errors.push({ code: 'INVALID_EXPORTED_AT', path: 'exportedAt', message: 'exportedAt tem de ser uma data ISO válida.' });
    }
  } else {
    errors.push({ code: 'MISSING_EXPORTED_AT', path: 'exportedAt', message: 'Falta exportedAt.' });
  }
  if (!Object.prototype.hasOwnProperty.call(raw, 'attempts')) {
    errors.push({ code: 'MISSING_ATTEMPTS', path: 'attempts', message: 'Falta a lista de tentativas.' });
    return { ok: false, errors, attempts: [] };
  }
  const list = validateAttemptList(raw.attempts, 'attempts');
  if (!list.ok) errors.push(...list.errors);
  if (errors.length > 0) return { ok: false, errors, attempts: [] };
  return { ok: true, errors: [], attempts: sortAttempts(list.attempts) };
}

/** Lê e valida texto JSON. Nunca lança. */
export function parseImport(text) {
  if (typeof text !== 'string') {
    return {
      ok: false,
      errors: [{ code: 'INVALID_INPUT', path: '', message: 'O conteúdo importado tem de ser texto.' }],
      attempts: [],
    };
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return {
      ok: false,
      errors: [{ code: 'INVALID_JSON', path: '', message: `O ficheiro não é JSON válido (${error.message}).` }],
      attempts: [],
    };
  }
  return validateExportPayload(parsed);
}

/** União de tentativas sem duplicar ids. Em caso de id repetido, a tentativa local prevalece. */
export function mergeAttempts(localAttempts, importedAttempts) {
  const byId = new Map();
  for (const attempt of localAttempts) {
    if (!byId.has(attempt.id)) byId.set(attempt.id, attempt);
  }
  let added = 0;
  let duplicates = 0;
  for (const attempt of importedAttempts) {
    if (byId.has(attempt.id)) {
      duplicates += 1;
      continue;
    }
    byId.set(attempt.id, attempt);
    added += 1;
  }
  return { attempts: sortAttempts([...byId.values()]), added, duplicates };
}

/**
 * Importa tentativas para o estado ativo.
 * - Valida tudo primeiro; se algo falhar, devolve o estado ativo intacto.
 * - Funde por id (importar duas vezes o mesmo ficheiro não duplica nada).
 * - O progresso resultante segue a tentativa mais recente de cada cartão.
 * - A sessão, o rascunho e as preferências locais mantêm-se.
 */
export function importAttempts(state, input) {
  const result = typeof input === 'string' ? parseImport(input) : validateExportPayload(input);
  if (!result.ok) {
    return { ok: false, errors: result.errors, state, added: 0, duplicates: 0 };
  }
  const merged = mergeAttempts(state.attempts, result.attempts);
  const attempts = merged.attempts;
  const session = state.session;
  let nextSession = session;
  if (session) {
    const ids = new Set(attempts.map((a) => a.id));
    nextSession = { ...session, answeredAttemptIds: session.answeredAttemptIds.filter((id) => ids.has(id)) };
  }
  return {
    ok: true,
    errors: [],
    state: {
      ...state,
      attempts,
      progress: buildProgress(attempts),
      session: nextSession,
      preferences: state.preferences ?? { direction: ALL_DIRECTIONS },
    },
    added: merged.added,
    duplicates: merged.duplicates,
    total: attempts.length,
  };
}
