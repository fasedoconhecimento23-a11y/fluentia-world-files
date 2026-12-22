const MAX_ID_LENGTH = 200;
const MAX_URL_LENGTH = 2048;

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isRelativePath(value) {
  if (!isNonEmptyString(value)) return false;
  // Must start with ./, ../ or be a relative path without protocol
  if (value.includes('://')) return false;
  if (value.startsWith('/') && !value.startsWith('./')) return false;
  return true;
}

function validateRecording(raw, index) {
  const errors = [];
  const prefix = `recordings[${index}]`;
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    errors.push({ code: 'INVALID_RECORDING', path: prefix, message: 'A gravação tem de ser um objeto.' });
    return errors;
  }
  if (!isNonEmptyString(raw.id) || raw.id.length > MAX_ID_LENGTH) {
    errors.push({ code: 'INVALID_ID', path: `${prefix}.id`, message: 'O id da gravação tem de ser texto não vazio (máx. 200 caracteres).' });
  }
  if (!isNonEmptyString(raw.path)) {
    errors.push({ code: 'INVALID_PATH', path: `${prefix}.path`, message: 'O caminho tem de ser texto não vazio.' });
  } else if (raw.path.length > MAX_URL_LENGTH) {
    errors.push({ code: 'PATH_TOO_LONG', path: `${prefix}.path`, message: 'O caminho é demasiado longo.' });
  } else if (!isRelativePath(raw.path)) {
    errors.push({ code: 'EXTERNAL_URL', path: `${prefix}.path`, message: 'O caminho tem de ser local (não pode ser um URL externo).' });
  }
  if (raw.label !== undefined && !isNonEmptyString(raw.label)) {
    errors.push({ code: 'INVALID_LABEL', path: `${prefix}.label`, message: 'A etiqueta tem de ser texto não vazio.' });
  }
  return errors;
}

export function validateCatalog(raw) {
  const errors = [];
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: [{ code: 'INVALID_CATALOG', path: '', message: 'O catálogo tem de ser um objeto.' }], catalog: null };
  }
  if (!Array.isArray(raw.recordings)) {
    errors.push({ code: 'MISSING_RECORDINGS', path: 'recordings', message: 'Falta a lista de gravações.' });
    return { ok: false, errors, catalog: null };
  }
  const seenIds = new Set();
  for (let i = 0; i < raw.recordings.length; i++) {
    const recordingErrors = validateRecording(raw.recordings[i], i);
    errors.push(...recordingErrors);
    if (recordingErrors.length === 0) {
      const id = raw.recordings[i].id;
      if (seenIds.has(id)) {
        errors.push({ code: 'DUPLICATE_ID', path: `recordings[${i}].id`, message: `O id "${id}" aparece mais de uma vez.` });
      } else {
        seenIds.add(id);
      }
    }
  }
  if (errors.length > 0) return { ok: false, errors, catalog: null };
  return { ok: true, errors: [], catalog: { recordings: raw.recordings.map((r) => ({ ...r })) } };
}

export function buildCatalog(raw) {
  const result = validateCatalog(raw);
  if (!result.ok) throw new TypeError(`Catálogo inválido: ${result.errors.map((e) => e.message).join(' ')}`);
  return result.catalog;
}

export function findRecording(catalog, recordingId) {
  if (catalog === null || typeof catalog !== 'object' || !Array.isArray(catalog.recordings)) return null;
  return catalog.recordings.find((r) => r.id === recordingId) ?? null;
}
