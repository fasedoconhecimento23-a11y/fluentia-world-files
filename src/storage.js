/**
 * FLUENTIA WORLD — Acesso tolerante a falhas ao armazenamento local.
 */
export const STORAGE_KEY = 'fluentia-world.review.state.v1';
export function detectBackend() {
  try { if (typeof globalThis !== 'undefined' && globalThis.localStorage) return globalThis.localStorage; } catch { return null; }
  return null;
}
