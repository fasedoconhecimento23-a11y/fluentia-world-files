// Formatos de dados da bancada. v1 = formato antigo; v2 = formato novo.
// Este modulo e partilhado pela app WebView e pelos testes Node.

export const SCHEMA_V1 = 1;
export const SCHEMA_V2 = 2;

export class BenchFormatError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'BenchFormatError';
    this.code = code;
    this.details = details;
  }
}

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function isIsoDate(value) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function validateSession(session, path, errors) {
  if (session === null) return;
  if (!isPlainObject(session)) {
    errors.push(`${path}: tem de ser um objeto ou null`);
    return;
  }
  if (typeof session.sessionId !== 'string' || session.sessionId.length === 0) {
    errors.push(`${path}.sessionId: texto obrigatorio`);
  }
  if (!Number.isInteger(session.level) || session.level < 1) {
    errors.push(`${path}.level: inteiro >= 1 obrigatorio`);
  }
  if (!Number.isInteger(session.questionIndex) || session.questionIndex < 0) {
    errors.push(`${path}.questionIndex: inteiro >= 0 obrigatorio`);
  }
  if (typeof session.pendingAnswer !== 'string') {
    errors.push(`${path}.pendingAnswer: texto obrigatorio`);
  }
  if (!isIsoDate(session.savedAt)) {
    errors.push(`${path}.savedAt: data ISO obrigatoria`);
  }
}

function validateLevel(level, path, errors) {
  if (!isPlainObject(level)) {
    errors.push(`${path}: tem de ser um objeto`);
    return;
  }
  if (typeof level.completed !== 'boolean') errors.push(`${path}.completed: booleano obrigatorio`);
  if (!isFiniteNumber(level.bestScore) || level.bestScore < 0) errors.push(`${path}.bestScore: numero >= 0 obrigatorio`);
  if (!Number.isInteger(level.stars) || level.stars < 0 || level.stars > 3) errors.push(`${path}.stars: inteiro 0..3 obrigatorio`);
  if (!isFiniteNumber(level.attempts) || level.attempts < 0) errors.push(`${path}.attempts: numero >= 0 obrigatorio`);
}

export function validateV1(state) {
  const errors = [];
  if (!isPlainObject(state)) return ['estado: tem de ser um objeto'];
  if (state.schemaVersion !== SCHEMA_V1) errors.push('schemaVersion: tem de ser 1');
  if (typeof state.userId !== 'string' || state.userId.length === 0) errors.push('userId: texto obrigatorio');
  if (!isPlainObject(state.progress) || !isPlainObject(state.progress.levels)) {
    errors.push('progress.levels: objeto obrigatorio');
  } else {
    for (const [key, level] of Object.entries(state.progress.levels)) {
      if (!/^\d+$/.test(key) || Number(key) < 1) {
        errors.push(`progress.levels.${key}: chave de nivel invalida`);
        continue;
      }
      validateLevel(level, `progress.levels.${key}`, errors);
    }
  }
  if (!Array.isArray(state.favorites) || state.favorites.some((item) => typeof item !== 'string' || item.length === 0)) {
    errors.push('favorites: lista de textos obrigatoria');
  }
  validateSession(state.suspendedSession, 'suspendedSession', errors);
  if (!isPlainObject(state.voice)) {
    errors.push('voice: objeto obrigatorio');
  } else {
    if (typeof state.voice.enabled !== 'boolean') errors.push('voice.enabled: booleano obrigatorio');
    if (!isFiniteNumber(state.voice.rate) || state.voice.rate <= 0) errors.push('voice.rate: numero > 0 obrigatorio');
    if (!isFiniteNumber(state.voice.pitch) || state.voice.pitch <= 0) errors.push('voice.pitch: numero > 0 obrigatorio');
    if (typeof state.voice.language !== 'string' || state.voice.language.length === 0) errors.push('voice.language: texto obrigatorio');
  }
  return errors;
}

export function validateV2(state) {
  const errors = [];
  if (!isPlainObject(state)) return ['estado: tem de ser um objeto'];
  if (state.schemaVersion !== SCHEMA_V2) errors.push('schemaVersion: tem de ser 2');
  if (!isPlainObject(state.migration)) {
    errors.push('migration: objeto obrigatorio');
  } else {
    if (state.migration.fromVersion !== SCHEMA_V1) errors.push('migration.fromVersion: tem de ser 1');
    if (!isIsoDate(state.migration.appliedAt)) errors.push('migration.appliedAt: data ISO obrigatoria');
    if (typeof state.migration.migrationId !== 'string' || state.migration.migrationId.length === 0) errors.push('migration.migrationId: texto obrigatorio');
    if (!Number.isInteger(state.migration.count) || state.migration.count < 1) errors.push('migration.count: inteiro >= 1 obrigatorio');
  }
  if (typeof state.userId !== 'string' || state.userId.length === 0) errors.push('userId: texto obrigatorio');
  if (!isPlainObject(state.progress) || !Array.isArray(state.progress.levels)) {
    errors.push('progress.levels: lista obrigatoria');
  } else {
    const seen = new Set();
    state.progress.levels.forEach((level, index) => {
      const path = `progress.levels[${index}]`;
      if (!isPlainObject(level)) {
        errors.push(`${path}: tem de ser um objeto`);
        return;
      }
      if (!Number.isInteger(level.level) || level.level < 1) {
        errors.push(`${path}.level: inteiro >= 1 obrigatorio`);
      } else if (seen.has(level.level)) {
        errors.push(`${path}.level: nivel duplicado (${level.level})`);
      } else {
        seen.add(level.level);
      }
      validateLevel(level, path, errors);
    });
  }
  if (!Array.isArray(state.favorites) || state.favorites.some((item) => typeof item !== 'string' || item.length === 0)) {
    errors.push('favorites: lista de textos obrigatoria');
  }
  validateSession(state.suspendedSession, 'suspendedSession', errors);
  if (!isPlainObject(state.voice)) {
    errors.push('voice: objeto obrigatorio');
  } else {
    if (typeof state.voice.enabled !== 'boolean') errors.push('voice.enabled: booleano obrigatorio');
    if (!isFiniteNumber(state.voice.rate) || state.voice.rate <= 0) errors.push('voice.rate: numero > 0 obrigatorio');
    if (!isFiniteNumber(state.voice.pitch) || state.voice.pitch <= 0) errors.push('voice.pitch: numero > 0 obrigatorio');
    if (typeof state.voice.locale !== 'string' || state.voice.locale.length === 0) errors.push('voice.locale: texto obrigatorio');
  }
  return errors;
}

// Inspeciona o texto guardado sem alterar nada.
// status: empty | v1 | v2 | unsupported | corrupt
export function inspectState(raw) {
  if (raw === null || raw === undefined || raw === '') {
    return { status: 'empty' };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { status: 'corrupt', reason: 'JSON invalido' };
  }
  if (!isPlainObject(parsed)) {
    return { status: 'corrupt', reason: 'O estado guardado nao e um objeto' };
  }
  if (!Object.prototype.hasOwnProperty.call(parsed, 'schemaVersion')) {
    return { status: 'corrupt', reason: 'schemaVersion em falta' };
  }
  if (parsed.schemaVersion === SCHEMA_V1) {
    return { status: 'v1', schemaVersion: 1, state: parsed };
  }
  if (parsed.schemaVersion === SCHEMA_V2) {
    return { status: 'v2', schemaVersion: 2, state: parsed };
  }
  return {
    status: 'unsupported',
    schemaVersion: parsed.schemaVersion,
    reason: `schemaVersion ${JSON.stringify(parsed.schemaVersion)} nao suportado`,
  };
}
