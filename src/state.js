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

export function serializeState(state) {
  return {
    stateVersion: STATE_VERSION,
    attempts: sortAttempts(state.attempts),
    progress: buildProgress(state.attempts),
    session: state.session ? { ...state.session } : null,
    preferences: { direction: state.preferences?.direction ?? ALL_DIRECTIONS },
  };
}

export function createStorage(backend, key) {
  return { key, backend };
}
