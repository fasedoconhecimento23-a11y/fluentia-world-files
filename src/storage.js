/**
 * FLUENTIA WORLD — Acesso tolerante a falhas ao armazenamento local.
 * Nunca lança por falhas do armazenamento: devolve sempre { ok, ... }.
 */

export const STORAGE_KEY = 'fluentia-world.review.state.v1';

export function describeStorageError(error) {
  if (!error) return 'Erro desconhecido.';
  const name = typeof error.name === 'string' && error.name ? error.name : 'Error';
  const message = typeof error.message === 'string' && error.message ? error.message : String(error);
  return `${name}: ${message}`;
}

/** Obtém localStorage sem lançar (o simples acesso pode lançar SecurityError). */
export function detectBackend() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Adaptador de armazenamento.
 * backend: objeto com getItem/setItem (por exemplo window.localStorage) ou null.
 */
export function createStorage(backend, key = STORAGE_KEY) {
  return {
    key,
    get available() {
      return backend != null;
    },
    load() {
      if (backend == null) {
        return { ok: false, found: false, raw: null, error: 'Armazenamento local indisponível.' };
      }
      let raw;
      try {
        raw = backend.getItem(key);
      } catch (error) {
        return { ok: false, found: false, raw: null, error: describeStorageError(error) };
      }
      if (raw == null) return { ok: true, found: false, raw: null, error: null };
      if (typeof raw !== 'string') {
        return { ok: false, found: false, raw: null, error: 'O valor guardado não é texto.' };
      }
      return { ok: true, found: true, raw, error: null };
    },
    save(value) {
      if (backend == null) {
        return { ok: false, error: 'Armazenamento local indisponível.' };
      }
      let text;
      try {
        text = JSON.stringify(value);
      } catch (error) {
        return { ok: false, error: describeStorageError(error) };
      }
      try {
        backend.setItem(key, text);
      } catch (error) {
        return { ok: false, error: describeStorageError(error) };
      }
      return { ok: true, error: null };
    },
    clear() {
      if (backend == null) {
        return { ok: false, error: 'Armazenamento local indisponível.' };
      }
      try {
        backend.removeItem(key);
      } catch (error) {
        return { ok: false, error: describeStorageError(error) };
      }
      return { ok: true, error: null };
    },
  };
}
