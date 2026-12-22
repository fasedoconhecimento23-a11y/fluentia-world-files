// Comparacao semantica entre o estado antes (v1) e depois (v2) da atualizacao.
import { SCHEMA_V2, inspectState, validateV2 } from './format.js';

function canonicalLevels(state) {
  if (state.schemaVersion === 1) {
    return Object.entries(state.progress.levels)
      .map(([key, level]) => ({
        level: Number(key),
        completed: level.completed,
        bestScore: level.bestScore,
        stars: level.stars,
        attempts: level.attempts,
      }))
      .sort((a, b) => a.level - b.level);
  }
  return [...state.progress.levels]
    .map((level) => ({
      level: level.level,
      completed: level.completed,
      bestScore: level.bestScore,
      stars: level.stars,
      attempts: level.attempts,
    }))
    .sort((a, b) => a.level - b.level);
}

// Extrai so os dados de aprendizagem, na mesma forma para v1 e v2.
export function extractBusinessState(state) {
  const voice = state.voice || {};
  return {
    userId: state.userId,
    levels: canonicalLevels(state),
    favorites: [...(state.favorites || [])],
    suspendedSession: state.suspendedSession === null || state.suspendedSession === undefined
      ? null
      : {
          sessionId: state.suspendedSession.sessionId,
          level: state.suspendedSession.level,
          questionIndex: state.suspendedSession.questionIndex,
          pendingAnswer: state.suspendedSession.pendingAnswer,
          savedAt: state.suspendedSession.savedAt,
        },
    voice: {
      enabled: voice.enabled,
      rate: voice.rate,
      pitch: voice.pitch,
      locale: state.schemaVersion === 1 ? voice.language : voice.locale,
    },
  };
}

function sameValue(a, b) {
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => sameValue(item, b[index]));
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const keysA = Object.keys(a).sort();
    const keysB = Object.keys(b).sort();
    if (keysA.length !== keysB.length) return false;
    return keysA.every((key, index) => key === keysB[index] && sameValue(a[key], b[key]));
  }
  return Object.is(a, b);
}

// Compara os dados de negocio antes/depois e lista diferencas com caminho.
export function compareBusinessStates(beforeState, afterState) {
  const before = extractBusinessState(beforeState);
  const after = extractBusinessState(afterState);
  const differences = [];

  const check = (path, a, b) => {
    if (!sameValue(a, b)) {
      differences.push({ path, before: a === undefined ? null : a, after: b === undefined ? null : b });
    }
  };

  check('userId', before.userId, after.userId);

  const beforeLevels = new Map(before.levels.map((level) => [level.level, level]));
  const afterLevels = new Map(after.levels.map((level) => [level.level, level]));
  for (const [levelNumber, levelBefore] of beforeLevels) {
    const levelAfter = afterLevels.get(levelNumber);
    if (!levelAfter) {
      differences.push({ path: `levels.${levelNumber}`, before: levelBefore, after: null });
      continue;
    }
    for (const field of ['completed', 'bestScore', 'stars', 'attempts']) {
      check(`levels.${levelNumber}.${field}`, levelBefore[field], levelAfter[field]);
    }
  }
  for (const levelNumber of afterLevels.keys()) {
    if (!beforeLevels.has(levelNumber)) {
      differences.push({ path: `levels.${levelNumber}`, before: null, after: afterLevels.get(levelNumber) });
    }
  }

  check('favorites', before.favorites, after.favorites);

  if (before.suspendedSession === null && after.suspendedSession === null) {
    // iguais
  } else if (before.suspendedSession === null || after.suspendedSession === null) {
    check('suspendedSession', before.suspendedSession, after.suspendedSession);
  } else {
    for (const field of ['sessionId', 'level', 'questionIndex', 'pendingAnswer', 'savedAt']) {
      check(`suspendedSession.${field}`, before.suspendedSession[field], after.suspendedSession[field]);
    }
  }

  for (const field of ['enabled', 'rate', 'pitch', 'locale']) {
    check(`voice.${field}`, before.voice[field], after.voice[field]);
  }

  return {
    ok: differences.length === 0,
    differences,
    before,
    after,
  };
}

// Verifica as invariantes do estado depois da migracao.
export function validateMigratedState(afterState) {
  const errors = validateV2(afterState);
  if (afterState && afterState.schemaVersion !== SCHEMA_V2) {
    errors.push(`schemaVersion: esperado 2, recebido ${afterState.schemaVersion}`);
  }
  if (afterState && afterState.migration && afterState.migration.count !== 1) {
    errors.push(`migration.count: esperado 1, recebido ${afterState.migration.count}`);
  }
  if (afterState && afterState.migration && afterState.migration.fromVersion !== 1) {
    errors.push(`migration.fromVersion: esperado 1, recebido ${afterState.migration.fromVersion}`);
  }
  return { ok: errors.length === 0, errors };
}

// Util para testes e para o script: inspeciona um texto e devolve o que interessa.
export function summarizeState(raw) {
  const inspected = inspectState(raw);
  if (inspected.status !== 'v1' && inspected.status !== 'v2') {
    return {
      status: inspected.status,
      schemaVersion: inspected.schemaVersion ?? null,
      migrationCount: null,
      state: null,
    };
  }
  return {
    status: inspected.status,
    schemaVersion: inspected.schemaVersion,
    migrationCount: inspected.status === 'v2' ? inspected.state.migration.count : null,
    state: inspected.state,
  };
}
