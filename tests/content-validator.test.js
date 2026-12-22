import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateContent } from '../../src/content/validator.js';

describe('content validator', () => {
  it('validates a minimal valid batch', () => {
    const batch = {
      format: 'fluentia-world.content',
      formatVersion: 1,
      words: [{ id: 'w1', en: 'test', senses: [{ id: 's1', pt: 'teste', definition: { en: 'a test', pt: 'um teste' } }] }],
      examples: [{ id: 'ex1', senseId: 's1', en: 'This is a test.', pt: 'Isto é um teste.' }],
      questions: [{ id: 'q1', senseId: 's1', direction: 'en-pt', prompt: 'test', options: ['teste', 'prova'], acceptedAnswers: ['teste'], exampleIds: ['ex1'], canonicalAnswer: 'teste', explanation: 'teste' }],
    };
    const result = validateContent(batch);
    assert.equal(result.ok, true);
    assert.equal(result.requiresHumanReview, true);
    assert.equal(result.naturalness, 'NATURALNESS_UNVERIFIED');
  });
  it('detects duplicate card IDs', () => {
    const batch = {
      format: 'fluentia-world.content',
      formatVersion: 1,
      words: [{ id: 'w1', en: 'test', senses: [{ id: 's1', pt: 'teste', definition: { en: 'a test', pt: 'um teste' } }] }],
      examples: [{ id: 'ex1', senseId: 's1', en: 'This is a test.', pt: 'Isto é um teste.' }],
      questions: [
        { id: 'q1', senseId: 's1', direction: 'en-pt', prompt: 'test', options: ['teste', 'prova'], acceptedAnswers: ['teste'], exampleIds: ['ex1'], canonicalAnswer: 'teste', explanation: 'teste' },
        { id: 'q1', senseId: 's1', direction: 'pt-en', prompt: 'teste', options: ['test', 'proof'], acceptedAnswers: ['test'], exampleIds: ['ex1'], canonicalAnswer: 'test', explanation: 'test' },
      ],
    };
    const result = validateContent(batch);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((e) => e.code === 'DUPLICATE_CARD_ID'));
  });
});
