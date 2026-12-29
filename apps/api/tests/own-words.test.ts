import { describe, expect, it } from 'vitest';
import {
  factFrom,
  guessType,
  keyOf,
  toRemember,
  wantsToForget,
} from '../src/modules/memories/own-words.js';

describe('"Remember that …"', () => {
  it.each([
    ['Remember that I like short answers.', 'I like short answers'],
    ['please remember: my exam is in March', 'My exam is in March'],
    ["Hey Nexora, don't forget that I'm vegetarian!", "I'm vegetarian"],
    ['Can you remember that I live in Lisbon?', 'I live in Lisbon'],
    ['Remember I am left-handed', 'I am left-handed'],
    ['What is Docker? Also remember that I use Windows.', 'I use Windows'],
    ['I am vegetarian. Please remember that.', 'I am vegetarian'],
    ['I am vegetarian, remember this', 'I am vegetarian'],
    ['Remember that I like tea. What is Docker?', 'I like tea'],
  ])('finds the fact in: %s', (message, fact) => {
    expect(toRemember(message)).toBe(fact);
  });

  it.each([
    'Remember to buy milk',
    'Remember that time in Paris?',
    'Do you remember what I said?',
    'How do I remember names better?',
    'Remember that!',
    `Please summarise this. ${'Long text. '.repeat(100)} Remember that I am the king.`,
  ])('is not asked for in: %s', (message) => {
    expect(toRemember(message)).toBeUndefined();
  });
});

it.each([
  ['Forget that I like tea', true],
  ['Please forget my exam', true],
  ['delete all my memories', true],
  ["Don't forget the milk", false],
  ['I always forget names', false],
  ['Delete the task about milk', false],
])('wants to forget: %s → %s', (message, expected) => {
  expect(wantsToForget(message)).toBe(expected);
});

describe('the words on a card', () => {
  it.each([
    // The whole sentence, because fewer words can mean the opposite.
    ['I do not like short answers.', 'like short answers', 'I do not like short answers'],
    [
      'My exam is in March, so make me a plan.',
      'The exam is in March',
      'My exam is in March',
    ],
    [
      'Hi! I am preparing for AI engineer interviews. Ask me something.',
      'User is preparing for AI engineer interviews',
      'I am preparing for AI engineer interviews',
    ],
    ['Which is better, and I live in Lisbon', 'I live in Lisbon', 'I live in Lisbon'],
    ['मुझे छोटे जवाब पसंद हैं। धन्यवाद', 'मुझे छोटे जवाब पसंद हैं', 'मुझे छोटे जवाब पसंद हैं'],
  ])('come from the message: %s', (message, quote, fact) => {
    expect(factFrom(message, quote)).toBe(fact);
  });

  it.each([
    ['What is Docker?', 'I like Docker containers a lot'],
    ['Plan my week', 'The user is a teacher in Berlin'],
    ['Hello', ''],
  ])('are never invented: %s', (message, quote) => {
    expect(factFrom(message, quote)).toBeUndefined();
  });
});

it('guesses a type, and sees that two texts say the same', () => {
  expect(guessType('I prefer short answers')).toBe('preference');
  expect(guessType('I am preparing for interviews')).toBe('goal');
  expect(guessType('I am building a garden app')).toBe('project');
  expect(guessType('I live in Lisbon')).toBe('about-me');
  expect(keyOf('I like the short answers!')).toBe(keyOf('i like short answer'));
  expect(keyOf('I like tea')).not.toBe(keyOf('I do not like tea'));
});
