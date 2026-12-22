/**
 * FLUENTIA WORLD — Estado da revisão.
 */
export const STATE_VERSION = 1;
export function createEmptyState() {
  return { stateVersion: STATE_VERSION, attempts: [], progress: {}, session: null, preferences: { direction: 'all' } };
}
