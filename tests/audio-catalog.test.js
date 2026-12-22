import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AUDIO_CATALOG_FORMAT,
  AUDIO_CATALOG_FORMAT_VERSION,
  createCatalog,
  createEmptyCatalog,
  isLocalRelativePath,
  loadCatalog,
  validateCatalog,
} from '../src/audio/catalog.js';
import { TEST_BASE_URL, makeTestCatalog } from './helpers/audio-fixtures.js';

function validCatalog() {
  return {
    format: AUDIO_CATALOG_FORMAT,
    formatVersion: AUDIO_CATALOG_FORMAT_VERSION,
    catalogId: 'mini',
    recordings: [
      { id: 'rec-one', file: 'sounds/one.wav', mime: 'audio/wav', title: 'Um', durationMs: 700 },
      { id: 'rec-two', file: 'sounds/two.wav' },
    ],
  };
}

test('catálogo válido: IDs únicos, caminhos locais e src resolvido contra a pasta do catálogo', () => {
  const catalog = makeTestCatalog(TEST_BASE_URL);
  assert.equal(catalog.recordings.length, 3);
  assert.equal(catalog.find('rec-one').src, 'https://app.teste/audio/sounds/one.wav');
  assert.equal(catalog.find('rec-three').file, 'sounds/three.wav');
  assert.equal(catalog.find('nao-existe'), null);
  assert.equal(catalog.find(null), null);
  assert.equal(catalog.recordings[1].mime, 'audio/wav');

  const noBase = createCatalog(validCatalog());
  assert.equal(noBase.find('rec-one').src, 'sounds/one.wav', 'sem baseUrl o caminho fica relativo');
  assert.equal(validateCatalog(validCatalog()).ok, true);
  assert.equal(isLocalRelativePath('sounds/one.wav'), true);
  assert.equal(isLocalRelativePath('a/b/c.mp3'), true);
});

test('catálogo rejeita estrutura inválida, IDs duplicados e versão desconhecida', () => {
  const cases = [
    [null, 'INVALID_CATALOG'],
    [[], 'INVALID_CATALOG'],
    [{ ...validCatalog(), format: 'outro' }, 'INVALID_FORMAT'],
    [{ ...validCatalog(), formatVersion: 2 }, 'UNSUPPORTED_VERSION'],
    [{ ...validCatalog(), recordings: [] }, 'INVALID_RECORDINGS'],
    [{ ...validCatalog(), recordings: 'x' }, 'INVALID_RECORDINGS'],
    [{ ...validCatalog(), recordings: [null] }, 'INVALID_RECORDING'],
    [{ ...validCatalog(), recordings: [validCatalog().recordings[0], { ...validCatalog().recordings[0], file: 'sounds/outro.wav' }] }, 'DUPLICATE_ID'],
    [{ ...validCatalog(), recordings: [{ id: 'id com espaço', file: 'sounds/a.wav' }] }, 'INVALID_ID'],
    [{ ...validCatalog(), recordings: [{ id: 'rec', file: '' }] }, 'MISSING_FILE'],
    [{ ...validCatalog(), recordings: [{ id: 'rec', file: 'sounds/a.wav', durationMs: -1 }] }, 'INVALID_FIELD'],
    [{ ...validCatalog(), recordings: [{ id: 'rec', file: 'sounds/a.wav', mime: '' }] }, 'INVALID_FIELD'],
  ];
  for (const [data, expectedCode] of cases) {
    const result = validateCatalog(data);
    assert.equal(result.ok, false, `devia falhar: ${expectedCode}`);
    const found = result.errors.find((error) => error.code === expectedCode);
    assert.ok(found, `código esperado em falta: ${expectedCode}; obtido: ${result.errors.map((e) => e.code).join(', ')}`);
    assert.ok(found.path && found.message);
    assert.throws(() => createCatalog(data), /Catálogo de áudio inválido/);
  }
});

test('catálogo nunca aceita URLs externas nem caminhos fora da aplicação', () => {
  const externalFiles = [
    'https://cdn.exemplo.com/audio/a.mp3',
    'http://exemplo.com/a.mp3',
    '//cdn.exemplo.com/a.mp3',
    'blob:https://exemplo.com/abc',
    'data:audio/wav;base64,AAAA',
    'file:///sdcard/a.mp3',
    '/audio/sounds/a.wav',
    '../segredo/a.wav',
    'sounds/../a.wav',
    'sounds\\a.wav',
    'sounds//a.wav',
    './sounds/a.wav',
  ];
  for (const file of externalFiles) {
    const data = { ...validCatalog(), recordings: [{ id: 'rec', file }] };
    const result = validateCatalog(data);
    assert.equal(result.ok, false, `devia rejeitar: ${file}`);
    const codes = result.errors.map((error) => error.code);
    assert.ok(
      codes.includes('EXTERNAL_URL_NOT_ALLOWED') || codes.includes('INVALID_FILE_PATH'),
      `código errado para ${file}: ${codes.join(', ')}`,
    );
    assert.equal(isLocalRelativePath(file), false, `caminho devia ser rejeitado: ${file}`);
  }
  const data = { ...validCatalog(), recordings: [{ id: 'rec', file: 'https://cdn.exemplo.com/a.mp3' }] };
  const finding = validateCatalog(data).errors[0];
  assert.equal(finding.code, 'EXTERNAL_URL_NOT_ALLOWED');
  assert.match(finding.message, /URLs externas não são permitidas/);
});

test('loadCatalog lê o JSON local e devolve catálogo vazio com erro seguro quando falha', async () => {
  const data = validCatalog();
  const okFetch = async (url) => {
    assert.equal(url, 'https://app.teste/audio/catalog.json');
    return { ok: true, status: 200, json: async () => data };
  };
  const ok = await loadCatalog('https://app.teste/audio/catalog.json', { fetchImpl: okFetch, baseUrl: TEST_BASE_URL });
  assert.equal(ok.ok, true);
  assert.equal(ok.errors.length, 0);
  assert.equal(ok.catalog.find('rec-one').src, 'https://app.teste/audio/sounds/one.wav');

  const notFound = await loadCatalog('https://app.teste/audio/catalog.json', {
    fetchImpl: async () => ({ ok: false, status: 404 }),
    baseUrl: TEST_BASE_URL,
  });
  assert.equal(notFound.ok, false);
  assert.equal(notFound.errors[0].code, 'CATALOG_UNAVAILABLE');
  assert.equal(notFound.catalog.recordings.length, 0);
  assert.equal(notFound.catalog.find('rec-one'), null);

  const network = await loadCatalog('https://app.teste/audio/catalog.json', {
    fetchImpl: async () => { throw new TypeError('Failed to fetch'); },
    baseUrl: TEST_BASE_URL,
  });
  assert.equal(network.ok, false);
  assert.equal(network.errors[0].code, 'CATALOG_UNAVAILABLE');

  const badJson = await loadCatalog('https://app.teste/audio/catalog.json', {
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('JSON'); } }),
    baseUrl: TEST_BASE_URL,
  });
  assert.equal(badJson.ok, false);
  assert.equal(badJson.errors[0].code, 'CATALOG_INVALID_JSON');

  const badData = await loadCatalog('https://app.teste/audio/catalog.json', {
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ ...data, recordings: [{ id: 'x', file: 'https://externo/a.mp3' }] }) }),
    baseUrl: TEST_BASE_URL,
  });
  assert.equal(badData.ok, false);
  assert.equal(badData.errors[0].code, 'EXTERNAL_URL_NOT_ALLOWED');
  assert.equal(badData.catalog.recordings.length, 0);

  const noFetch = await loadCatalog('https://app.teste/audio/catalog.json', { fetchImpl: null, baseUrl: TEST_BASE_URL });
  assert.equal(noFetch.ok, false);
  assert.equal(noFetch.errors[0].code, 'CATALOG_UNAVAILABLE');

  const empty = createEmptyCatalog();
  assert.equal(empty.find('qualquer'), null);
  assert.deepEqual(empty.recordings, []);
});
