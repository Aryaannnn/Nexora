import { describe, expect, it } from 'vitest';
import { spokenText } from '../src/modules/speech/spoken-text.js';

const said = (markdown: string) => spokenText(markdown).sentences.map(({ text }) => text);

describe('leaves out', () => {
  it.each([
    [
      'code',
      'Run this now, and wait a little:\n\n```js\nalert(1)\n```\n\nThen reload the whole page.',
    ],
    ['code without an end', 'Run this now, and wait a little:\n\n```js\nalert(1)'],
    [
      'a table',
      'Run this now, and wait a little:\n\n| alert | b |\n| - | - |\n| 1 | 2 |',
    ],
    ['HTML', 'Run this now, and wait a little:\n\n<div>alert</div>'],
    [
      'a picture',
      'Run this now, and wait a little:\n\n![alert](https://a.example/b.png)',
    ],
    ['short code', 'Run this now, and wait a little: `alert(1);`'],
  ])('%s', (_name, markdown) => {
    expect(said(markdown)[0]).toBe('Run this now, and wait a little:');
    expect(said(markdown).join(' ')).not.toMatch(/alert|\||div/);
  });

  it('web addresses, but not the words of a link', () => {
    expect(said('Read [the long guide](https://a.example/x) before you begin.')).toEqual([
      'Read the long guide before you begin.',
    ]);
    expect(said('The guide is here (https://a.example/x?y=1), so read it.')).toEqual([
      'The guide is here, so read it.',
    ]);
    expect(said('It is at www.a.example and <https://b.example> as well.')).toEqual([
      'It is at and as well.',
    ]);
  });

  it('the numbers of sources, but no other numbers', () => {
    expect(said('The office opens at 9 [1], or at 10 on Fridays [2, 3].')).toEqual([
      'The office opens at 9, or at 10 on Fridays.',
    ]);
  });

  it('stars, hash signs and little pictures', () => {
    expect(
      said('## Your day 🎉\n\n**Call** the _dentist_ before 11:30, please! 📞'),
    ).toEqual(['Your day.', 'Call the dentist before 11:30, please!']);
  });
});

it('keeps a simple name from the code, so that the sentence makes sense', () => {
  expect(said('Use `print` or `npm run dev` to see what happens.')).toEqual([
    'Use print or npm run dev to see what happens.',
  ]);
});

it('says the speed of the wind in words', () => {
  expect(said('There is a wind of 12 km/h today.')).toEqual([
    'There is a wind of 12 kilometers per hour today.',
  ]);
  expect(said('आज हवा की गति 12 km/h है।')[0]).toContain('12 किलोमीटर प्रति घंटा');
});

it('gives each point of a list its own sentence', () => {
  expect(
    said('Today:\n\n1. Call the dentist about the tooth\n2. Buy some milk and bread'),
  ).toEqual(['Today:', 'Call the dentist about the tooth.', 'Buy some milk and bread.']);
});

it('knows Hindi by its letters', () => {
  const text =
    'आज आपके दो काम बाकी हैं। पहला काम है डॉक्टर को फ़ोन करना।\n\nThat was the whole list for today.';
  expect(spokenText(text).sentences).toEqual([
    { text: 'आज आपके दो काम बाकी हैं।', language: 'hi' },
    { text: 'पहला काम है डॉक्टर को फ़ोन करना।', language: 'hi' },
    { text: 'That was the whole list for today.', language: 'en' },
  ]);
});

it('says nothing if there is nothing to say', () => {
  for (const text of [
    '',
    '```\nx = 1\n```',
    '| a |\n| - |\n| b |',
    '🎉',
    '---',
    '你好。',
  ]) {
    expect(spokenText(text)).toEqual({ sentences: [], isCut: false });
  }
});

describe('a long text', () => {
  it('begins with short parts, so that the voice keeps up', () => {
    const text = `# Food\n\n${'Plants make their own food from light, and they need only water and air for it, all day long, '.repeat(3)}and more.`;
    const lengths = said(text).map(({ length }) => length);
    expect(lengths[0]).toBe(5);
    expect(lengths[1]).toBeLessThanOrEqual(80);
    expect(lengths[2]).toBeLessThanOrEqual(lengths[1]! * 1.5);
    expect(said(text)[1]).toMatch(/,$/);
  });

  it('is cut into short parts, and no word is lost', () => {
    const long = `${'We walked along the river, and then we sat down for a while'.repeat(9)}.`;
    const parts = said(long);
    expect(Math.max(...parts.map(({ length }) => length))).toBeLessThanOrEqual(240);
    expect(parts.join(' ').replace(/\s/g, '')).toBe(long.replace(/\s/g, ''));
  });

  it('may be one word without a space', () => {
    const parts = said('x'.repeat(1000));
    expect(parts.join('')).toBe(`${'x'.repeat(1000)}.`);
    expect(Math.max(...parts.map(({ length }) => length))).toBeLessThanOrEqual(240);
  });

  it('ends after about ten minutes, and says so', () => {
    const { sentences, isCut } = spokenText(
      'This is one more sentence to read. '.repeat(500),
    );
    expect(isCut).toBe(true);
    const letters = sentences.reduce((sum, { text }) => sum + text.length, 0);
    expect(letters).toBeGreaterThan(8000);
    expect(letters).toBeLessThanOrEqual(9000);
  });
});
