import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { exportState, parseImport, importAttempts, mergeAttempts } from '../src/portability.js';
import { createEmptyState } from '../src/state.js';

describe('portability', () => {
  it('exports state', () => {
    const state = createEmptyState();
    const exported = exportState(state);
    assert.equal(exported.format, 'fluentia-world.review');
    assert.equal(exported.formatVersion, 1);
    assert.ok(Array.isArray(exported.attempts));
  });
  it('parses invalid JSON', () => {
    const result = parseImport('not json');
    assert.equal(result.ok, false);
  });
  it('imports empty attempts', () => {
    const state = createEmptyState();
    const result = importAttempts(state, JSON.stringify({ format: 'fluentia-world.review', formatVersion: 1, exportedAt: new Date().toISOString(), attempts: [] }));
    assert.equal(result.ok, true);
    assert.equal(result.added, 0);
  });
  it('merges attempts', () => {
    const result = mergeAttempts([], []);
    assert.equal(result.added, 0);
    assert.equal(result.duplicates, 0);
  });
});
