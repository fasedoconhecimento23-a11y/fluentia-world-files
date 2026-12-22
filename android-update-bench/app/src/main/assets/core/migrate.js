// Migracao v1 -> v2 e abertura do estado com idempotencia.
import {
  BenchFormatError,
  SCHEMA_V1,
  SCHEMA_V2,
  inspectState,
  isPlainObject,
  validateV1,
  validateV2,
} from './format.js';

const KNOWN_V1_KEYS = ['schemaVersion', 'userId', 'progress', 'favorites', 'suspendedSession', 'voice'];

function toIso(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new BenchFormatError('INVALID_DATE', 'Data invalida para appliedAt');
  return date.toISOString();
}

function defaultMigrationId() {
  return `mig-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// Converte o formato antigo (v1) no formato novo (v2) sem perder dados.
// Nao altera o objeto recebido. Lanca BenchFormatError se o v1 for invalido.
export function migrateV1ToV2(v1, { now = new Date(), migrationId = defaultMigrationId() } = {}) {
  const errors = validateV1(v1);
  if (errors.length > 0) {
    throw new BenchFormatError('V1_INVALID', `Formato v1 invalido: ${errors.join('; ')}`, { errors });
  }
  const extras = {};
  for (const [key, value] of Object.entries(v1)) {
    if (!KNOWN_V1_KEYS.includes(key)) extras[key] = value;
  }

  const levels = Object.entries(v1.progress.levels)
    .map(([key, level]) => ({
      level: Number(key),
      completed: level.completed,
      bestScore: level.bestScore,
      stars: level.stars,
      attempts: level.attempts,
    }))
    .sort((a, b) => a.level - b.level);

  const { levels: _oldLevels, ...progressExtras } = v1.progress;
  const { language, ...voiceRest } = v1.voice;

  return {
    ...extras,
    schemaVersion: SCHEMA_V2,
    migration: {
      fromVersion: SCHEMA_V1,
      appliedAt: toIso(now),
      migrationId: String(migrationId),
      count: 1,
    },
    userId: v1.userId,
    progress: {
      ...progressExtras,
      levels,
    },
    favorites: [...v1.favorites],
    suspendedSession: v1.suspendedSession === null ? null : { ...v1.suspendedSession },
    voice: {
      ...voiceRest,
      enabled: v1.voice.enabled,
      rate: v1.voice.rate,
      pitch: v1.voice.pitch,
      locale: language,
    },
  };
}

// Decide o que fazer com o texto guardado, sem escrever.
// action: empty | migrated | already-migrated | read-only | blocked
export function ensureMigrated(raw, { appFormatVersion, now = new Date(), migrationId } = {}) {
  const inspected = inspectState(raw);
  if (inspected.status === 'empty') {
    return { action: 'empty', status: 'empty', state: null, inspected };
  }
  if (inspected.status === 'corrupt') {
    return { action: 'blocked', status: 'corrupt', state: null, reason: inspected.reason, inspected };
  }
  if (inspected.status === 'unsupported') {
    return {
      action: 'blocked',
      status: 'unsupported',
      schemaVersion: inspected.schemaVersion,
      state: null,
      reason: inspected.reason,
      inspected,
    };
  }
  if (inspected.status === 'v2') {
    const errors = validateV2(inspected.state);
    if (errors.length > 0) {
      return {
        action: 'blocked',
        status: 'corrupt',
        state: null,
        reason: `Formato v2 invalido: ${errors.join('; ')}`,
        inspected,
      };
    }
    return {
      action: 'already-migrated',
      status: 'v2',
      state: inspected.state,
      migration: inspected.state.migration,
      inspected,
    };
  }
  // v1
  if (!(Number(appFormatVersion) >= 2)) {
    return { action: 'read-only', status: 'v1', state: inspected.state, inspected };
  }
  try {
    const state = migrateV1ToV2(inspected.state, { now, migrationId });
    return { action: 'migrated', status: 'v2', state, inspected };
  } catch (error) {
    return {
      action: 'blocked',
      status: 'corrupt',
      state: null,
      reason: error.message,
      errorCode: error.code || 'MIGRATION_FAILED',
      inspected,
    };
  }
}

// Abre o estado: le, migra se for preciso e guarda apenas quando ha migracao.
// O backend tem de ter readState() e writeState(texto).
// Se writeState falhar, devolve action 'write-failed' e diz se o novo estado ficou
// ou nao gravado (persisted). O ficheiro antigo nunca e apagado antes de o novo
// estar escrito (a escrita atomica pertence ao backend).
export function openState({ backend, appFormatVersion, now = new Date(), createId = defaultMigrationId } = {}) {
  if (!backend || typeof backend.readState !== 'function' || typeof backend.writeState !== 'function') {
    throw new TypeError('backend com readState() e writeState() obrigatorio');
  }
  const rawBefore = backend.readState();
  const result = ensureMigrated(rawBefore, {
    appFormatVersion,
    now,
    migrationId: typeof createId === 'function' ? createId() : createId,
  });
  if (result.action !== 'migrated') {
    return { ...result, wrote: false, rawBefore };
  }
  const newRaw = JSON.stringify(result.state, null, 2);
  try {
    backend.writeState(newRaw);
  } catch (error) {
    let rawNow = null;
    try {
      rawNow = backend.readState();
    } catch {
      rawNow = null;
    }
    const persisted = rawNow === newRaw;
    return {
      ...result,
      action: 'write-failed',
      wrote: false,
      persisted,
      writeError: { code: error.code || 'WRITE_FAILED', message: error.message },
      rawBefore,
      rawAfter: rawNow,
    };
  }
  return { ...result, wrote: true, rawBefore, rawAfter: newRaw };
}

export { isPlainObject };
