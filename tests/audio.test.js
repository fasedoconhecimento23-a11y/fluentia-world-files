import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AUDIO_ERROR_CODES, audioError } from '../../src/audio/errors.js';
import { validateCatalog, buildCatalog, findRecording } from '../../src/audio/catalog.js';

describe('audio errors', () => {
  it('has all error codes', () => {
    assert.equal(AUDIO_ERROR_CODES.RECORDING_NOT_IN_CATALOG, 'RECORDING_NOT_IN_CATALOG');
    assert.equal(AUDIO_ERROR_CODES.AUDIO_FILE_MISSING, 'AUDIO_FILE_MISSING');
    assert.equal(AUDIO_ERROR_CODES.AUDIO_UNREADABLE, 'AUDIO_UNREADABLE');
    assert.equal(AUDIO_ERROR_CODES.PLAYBACK_BLOCKED, 'PLAYBACK_BLOCKED');
    assert.equal(AUDIO_ERROR_CODES.PLAYBACK_FAILED, 'PLAYBACK_FAILED');
  });
  it('creates audio error', () => {
    const err = audioError(AUDIO_ERROR_CODES.AUDIO_FILE_MISSING);
    assert.equal(err.code, 'AUDIO_FILE_MISSING');
    assert.ok(err.message);
  });
});

describe('audio catalog', () => {
  it('validates catalog', () => {
    const result = validateCatalog({ recordings: [{ id: 'r1', path: './sounds/test.wav' }] });
    assert.equal(result.ok, true);
  });
  it('rejects external URLs', () => {
    const result = validateCatalog({ recordings: [{ id: 'r1', path: 'https://example.com/test.wav' }] });
    assert.equal(result.ok, false);
  });
  it('rejects duplicate IDs', () => {
    const result = validateCatalog({ recordings: [{ id: 'r1', path: './a.wav' }, { id: 'r1', path: './b.wav' }] });
    assert.equal(result.ok, false);
  });
  it('finds recording', () => {
    const catalog = buildCatalog({ recordings: [{ id: 'r1', path: './a.wav' }] });
    assert.deepEqual(findRecording(catalog, 'r1'), { id: 'r1', path: './a.wav' });
    assert.equal(findRecording(catalog, 'nope'), null);
  });
});
