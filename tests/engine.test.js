import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildDeck, cardKey, DIRECTIONS, dueQueue, isCorrectAnswer, normalizeAnswer, nextSchedule } from '../src/engine.js';

const senses = [
  { id: 'interest-finance', word: 'interest', en: 'interest', pt: 'juros', sense: { en: 'money', pt: 'rendimento' }, explanation: 'juros' },
  { id: 'interest-curiosity', word: 'interest', en: 'interest', pt: 'interesse', sense: { en: 'curiosity', pt: 'curiosidade' }, explanation: 'interesse' },
];

describe('engine', () => {
  it('builds deck with 2 senses × 2 directions = 4 cards', () => {
    const deck = buildDeck(senses);
    assert.equal(deck.cards.length, 4);
    assert.equal(deck.senses.length, 2);
  });
  it('card keys are stable', () => {
    assert.equal(cardKey('interest-finance', 'en-pt'), 'interest-finance:en-pt');
  });
  it('normalizes answers', () => {
    assert.equal(normalizeAnswer('  MARGEM! '), 'margem');
    assert.equal(normalizeAnswer('FÓSFORO'), 'fosforo');
  });
  it('checks correct answers', () => {
    const deck = buildDeck(senses);
    const card = deck.byKey.get('interest-finance:en-pt');
    assert.equal(isCorrectAnswer(card.sense, card.direction, 'juros'), true);
    assert.equal(isCorrectAnswer(card.sense, card.direction, 'interesse'), false);
  });
  it('nextSchedule advances on correct', () => {
    const result = nextSchedule(null, true, Date.now());
    assert.equal(result.step, 1);
    assert.equal(result.intervalDays, 1);
  });
  it('nextSchedule resets on wrong', () => {
    const result = nextSchedule(null, false, Date.now());
    assert.equal(result.step, 0);
    assert.equal(result.intervalDays, 0);
  });
});
