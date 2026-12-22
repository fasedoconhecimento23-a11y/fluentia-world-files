/**
 * Catálogo local de gravações FLUENTIA WORLD.
 * O catálogo só aceita ficheiros locais relativos: não aceita URLs externas.
 */

export const AUDIO_CATALOG_FORMAT = 'fluentia-world.audio-catalog';
export const AUDIO_CATALOG_FORMAT_VERSION = 1;

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const EXTERNAL_URL_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Um caminho de ficheiro local relativo, sem esquema, sem `//`, sem `..` e sem `\`. */
export function isLocalRelativePath(file) {
  if (!isNonEmptyString(file) || file.length > 300) return false;
  if (EXTERNAL_URL_RE.test(file) || file.startsWith('//') || file.startsWith('/') || file.includes('\\')) return false;
  const parts = file.split('/');
  return parts.every((part) => part !== '' && part !== '.' && part !== '..');
}

/**
 * Valida a estrutura do catálogo. Devolve `{ ok, errors }`, sem lançar.
 * Cada erro tem `{ code, path, message }`.
 */
export function validateCatalog(data) {
  const errors = [];
  const add = (code, path, message) => errors.push({ code, path, message });

  if (!isPlainObject(data)) {
    add('INVALID_CATALOG', '(raiz)', 'O catálogo tem de ser um objeto JSON.');
    return { ok: false, errors };
  }
  if (data.format !== AUDIO_CATALOG_FORMAT) {
    add('INVALID_FORMAT', 'format', `O campo "format" tem de ser "${AUDIO_CATALOG_FORMAT}".`);
  }
  if (data.formatVersion !== AUDIO_CATALOG_FORMAT_VERSION) {
    add(
      'UNSUPPORTED_VERSION',
      'formatVersion',
      `A versão de catálogo "${String(data.formatVersion)}" não é suportada; esta ferramenta lê a versão ${AUDIO_CATALOG_FORMAT_VERSION}.`,
    );
  }
  if (data.catalogId !== undefined && !isNonEmptyString(data.catalogId)) {
    add('INVALID_FIELD', 'catalogId', '"catalogId" tem de ser texto não vazio quando existe.');
  }
  if (!Array.isArray(data.recordings) || data.recordings.length === 0) {
    add('INVALID_RECORDINGS', 'recordings', 'O catálogo precisa de pelo menos uma gravação em "recordings".');
    return { ok: errors.length === 0, errors };
  }

  const seenIds = new Map();
  data.recordings.forEach((recording, index) => {
    const path = `recordings[${index}]`;
    if (!isPlainObject(recording)) {
      add('INVALID_RECORDING', path, 'A gravação tem de ser um objeto.');
      return;
    }
    if (typeof recording.id !== 'string' || !ID_RE.test(recording.id)) {
      add('INVALID_ID', `${path}.id`, 'O ID da gravação tem de usar letras, números, ".", "_" ou "-".');
    } else if (seenIds.has(recording.id)) {
      add(
        'DUPLICATE_ID',
        `${path}.id`,
        `ID de gravação duplicado: "${recording.id}" já foi usado em recordings[${seenIds.get(recording.id)}].`,
      );
    } else {
      seenIds.set(recording.id, index);
    }

    if (!isNonEmptyString(recording.file)) {
      add('MISSING_FILE', `${path}.file`, 'A gravação precisa de um caminho local em "file".');
    } else if (EXTERNAL_URL_RE.test(recording.file) || recording.file.startsWith('//')) {
      add(
        'EXTERNAL_URL_NOT_ALLOWED',
        `${path}.file`,
        'URLs externas não são permitidas. Use um ficheiro de áudio local relativo dentro da aplicação.',
      );
    } else if (!isLocalRelativePath(recording.file)) {
      add(
        'INVALID_FILE_PATH',
        `${path}.file`,
        'O caminho do ficheiro tem de ser relativo, sem começar por "/", sem "..", sem "\\" e sem segmentos vazios.',
      );
    }

    if (recording.mime !== undefined && !isNonEmptyString(recording.mime)) {
      add('INVALID_FIELD', `${path}.mime`, '"mime" tem de ser texto não vazio quando existe.');
    }
    if (recording.title !== undefined && typeof recording.title !== 'string') {
      add('INVALID_FIELD', `${path}.title`, '"title" tem de ser texto.');
    }
    if (
      recording.durationMs !== undefined &&
      (typeof recording.durationMs !== 'number' || !Number.isFinite(recording.durationMs) || recording.durationMs <= 0)
    ) {
      add('INVALID_FIELD', `${path}.durationMs`, '"durationMs" tem de ser um número positivo quando existe.');
    }
  });

  return { ok: errors.length === 0, errors };
}

function resolveSource(file, baseUrl) {
  if (!baseUrl) return file;
  return new URL(file, baseUrl).href;
}

/**
 * Cria um catálogo imutável a partir de dados já validados.
 * `baseUrl` é o URL absoluto da pasta contra a qual os caminhos `file` são resolvidos.
 * Sem `baseUrl`, `src` fica igual a `file` (útil em testes).
 */
export function createCatalog(data, { baseUrl } = {}) {
  const validation = validateCatalog(data);
  if (!validation.ok) {
    const error = new Error(`Catálogo de áudio inválido: ${validation.errors[0]?.message ?? 'erro desconhecido'}`);
    error.code = 'INVALID_AUDIO_CATALOG';
    error.errors = validation.errors;
    throw error;
  }
  const byId = new Map();
  const recordings = data.recordings.map((recording) => {
    const item = Object.freeze({
      id: recording.id,
      file: recording.file,
      mime: recording.mime ?? 'audio/wav',
      title: recording.title ?? recording.id,
      durationMs: recording.durationMs ?? null,
      src: resolveSource(recording.file, baseUrl),
    });
    byId.set(item.id, item);
    return item;
  });
  return Object.freeze({
    format: AUDIO_CATALOG_FORMAT,
    formatVersion: AUDIO_CATALOG_FORMAT_VERSION,
    catalogId: data.catalogId ?? null,
    recordings: Object.freeze(recordings),
    find(recordingId) {
      return typeof recordingId === 'string' ? byId.get(recordingId) ?? null : null;
    },
  });
}

/** Catálogo vazio: o leitor continua a funcionar e cada gravação dá erro seguro. */
export function createEmptyCatalog() {
  return Object.freeze({
    format: AUDIO_CATALOG_FORMAT,
    formatVersion: AUDIO_CATALOG_FORMAT_VERSION,
    catalogId: null,
    recordings: Object.freeze([]),
    find() {
      return null;
    },
  });
}

/**
 * Lê o catálogo de um URL local (JSON) e devolve `{ ok, catalog, errors }`. Nunca lança.
 * Não descarrega áudio; só lê o catálogo.
 */
export async function loadCatalog(catalogUrl, { fetchImpl = globalThis.fetch, baseUrl } = {}) {
  if (typeof fetchImpl !== 'function') {
    return {
      ok: false,
      catalog: createEmptyCatalog(),
      errors: [{ code: 'CATALOG_UNAVAILABLE', path: 'catalog', message: 'Não há função de leitura disponível para carregar o catálogo.' }],
    };
  }
  let response;
  try {
    response = await fetchImpl(catalogUrl, { method: 'GET' });
  } catch (error) {
    return {
      ok: false,
      catalog: createEmptyCatalog(),
      errors: [{ code: 'CATALOG_UNAVAILABLE', path: 'catalog', message: `Não foi possível ler o catálogo local: ${error?.message ?? 'falha de rede'}.` }],
    };
  }
  if (!response || !response.ok) {
    return {
      ok: false,
      catalog: createEmptyCatalog(),
      errors: [{ code: 'CATALOG_UNAVAILABLE', path: 'catalog', message: `O catálogo local respondeu com o estado ${response?.status ?? 'desconhecido'}.` }],
    };
  }
  let data;
  try {
    data = await response.json();
  } catch {
    return {
      ok: false,
      catalog: createEmptyCatalog(),
      errors: [{ code: 'CATALOG_INVALID_JSON', path: 'catalog', message: 'O catálogo local não contém JSON válido.' }],
    };
  }
  const validation = validateCatalog(data);
  if (!validation.ok) {
    return { ok: false, catalog: createEmptyCatalog(), errors: validation.errors };
  }
  let resolvedBase = baseUrl;
  if (!resolvedBase && typeof globalThis.location?.href === 'string') {
    try {
      resolvedBase = new URL('.', new URL(catalogUrl, globalThis.location.href)).href;
    } catch {
      resolvedBase = undefined;
    }
  }
  return { ok: true, catalog: createCatalog(data, { baseUrl: resolvedBase }), errors: [] };
}
