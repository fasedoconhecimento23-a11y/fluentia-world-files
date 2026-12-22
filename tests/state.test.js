import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyState, validateStoredState, startSession, submitResponse, continueSession, endSession } from '../src/state.js';
import { buildDeck } from '../src/engine.js';

const senses = [
  { id: 'interest-finance', word: 'interest', en: 'interest', pt: 'juros', sense: { en: 'money', pt: 'rendimento' }, explanation: 'juros' },
];

describe('state', () => {
  it('creates empty state', () => {
    const s = createEmptyState();
    assert.equal(s.stateVersion, 1);
    assert.deepEqual(s.attempts, []);
    assert.equal(s.session, null);
  });
  it('validates stored state', () => {
    const s = createEmptyState();
    const result = validateStoredState(s);
    assert.equal(result.ok, true);
  });
  it('starts session', () => {
    const deck = buildDeck(senses);
    const s = createEmptyState();
    const result = startSession(s, { deck, direction: 'all', now: Date.now(), createId: () => 'test-id' });
    assert.equal(result.ok, true);
    assert.equal(result.started, true);
  });
});
