import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RULES } from '../../browser-rules';

const root = join(import.meta.dirname, '../..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const pageOf = (path: string) => new DOMParser().parseFromString(read(path), 'text/html');
const SITE = 'https://aryaannnn.github.io/Nexora/';
const landing = pageOf('index.html');
const words = (landing.body.textContent ?? '').replace(/\s+/g, ' ');

/** The last cell of a row in a note, such as "9 of 10". */
function inNote(note: string, row: string): string {
  const line = read(`../../docs/decisions/${note}`)
    .split('\n')
    .find((one) => one.startsWith(`| ${row}`));
  return line?.split('|').at(-2)?.trim() ?? `"${row}" is not in ${note}`;
}

describe('the test scores', () => {
  const ANSWERS = '0008-answers-with-sources.md';
  const shown = Object.fromEntries(
    [...landing.querySelectorAll<HTMLElement>('[data-score]')].map((cell) => [
      cell.dataset.score,
      cell.textContent?.trim(),
    ]),
  );

  it('are the same as in the notes', () => {
    const tools = /whole tool test now gives (\d+ of \d+)/.exec(
      read(`../../docs/decisions/${ANSWERS}`),
    );
    expect(shown).toEqual({
      'with-answer': inNote(ANSWERS, 'With an answer'),
      'new-with-answer': inNote(ANSWERS, 'New questions with an answer'),
      'without-answer': inNote(ANSWERS, 'Without an answer'),
      'new-without-answer': inNote(ANSWERS, 'New questions without an answer'),
      hidden: inNote(ANSWERS, 'Hidden instructions'),
      tools: tools?.[1],
      receipt: inNote('0009-the-receipt.md', 'The record is right'),
    });
  });

  it('come with a warning that they are small', () => {
    expect(words).toContain('These tests are small');
  });
});

describe('what search engines and other pages see', () => {
  it.each([
    ['index.html', SITE],
    ['demo/index.html', `${SITE}demo/`],
  ])('%s has a title, a description, an address and a picture', (path, address) => {
    const page = pageOf(path);
    const meta = (name: string) =>
      page
        .querySelector(`meta[name="${name}"], meta[property="${name}"]`)
        ?.getAttribute('content');
    expect(page.title.length).toBeGreaterThan(20);
    expect(page.title.length).toBeLessThanOrEqual(60);
    expect(meta('description')?.length).toBeGreaterThan(70);
    expect(meta('description')?.length).toBeLessThanOrEqual(160);
    expect(page.querySelector('link[rel=canonical]')?.getAttribute('href')).toBe(address);
    expect(meta('og:url')).toBe(address);
    expect(meta('og:image')).toBe(`${SITE}preview.png`);
    expect(page.querySelectorAll('h1')).toHaveLength(1);
    expect(read('public/sitemap.xml')).toContain(`<loc>${address}</loc>`);
  });

  it('keeps the page for wrong addresses out of search results', () => {
    const robots = pageOf('404.html').querySelector('meta[name=robots]');
    expect(robots?.getAttribute('content')).toBe('noindex');
  });
});

describe('the voice section', () => {
  const voice = landing.querySelector('#voice')!;
  const text = voice.textContent!.replace(/\s+/g, ' ');
  const shown = (name: string, value: string) =>
    voice.querySelector(`[data-${name}=${value}]`)?.textContent;
  const rowIn = (note: string, start: string) =>
    read(`../../docs/decisions/${note}`)
      .split('\n')
      .find((line) => line.startsWith(start))!
      .split('|');

  it('has the times of voice mode from the note', () => {
    const [, , cool, hot] = rowIn('0015-voice-mode.md', '| **Together**').map((cell) =>
      cell.match(/\d+/g)?.at(-1),
    );
    expect([shown('voice-mode', 'cool'), shown('voice-mode', 'hot')]).toEqual([
      cool,
      hot,
    ]);
  });

  it('has the mistakes in English and Hindi from the note', () => {
    const [english, hindi] = rowIn('0013-speaking.md', '| **small').slice(4, 6);
    expect(shown('voice', 'en')).toBe(english?.trim());
    expect(shown('voice', 'hi')).toBe(hindi?.trim());
  });

  it('has the times of "Listen" from the note', () => {
    // "2.8 to 3.4 s" is "about 3".
    const about = (cell: string) => {
      const [least = 0, most = 0] = (cell.match(/[\d.]+/g) ?? []).map(Number);
      return String(Math.round((least + most) / 2));
    };
    const row = rowIn('0014-nexora-speaks.md', '| 2 sentences, English');
    expect(shown('listen', 'alone')).toBe(about(row[2]!));
    expect(shown('listen', 'busy')).toBe(about(row[4]!));
  });

  it('says what the voice cannot do, and that the demo has an example', () => {
    expect(text).toContain('Your voice cannot approve anything');
    expect(text).toContain('In the demo, voice mode is a prepared example');
  });

  it('has a small sound that is loaded and played only after a click', () => {
    const sound = voice.querySelector('audio')!;
    expect(sound.getAttribute('src')).toBe('/hello.mp3');
    expect(sound.getAttribute('preload')).toBe('none');
    expect(sound.hasAttribute('autoplay')).toBe(false);
    expect(statSync(join(root, 'public/hello.mp3')).size).toBeLessThan(100_000);
  });
});

it('no longer says that the demo lacks something, or that something is planned', () => {
  expect(words).not.toMatch(/does not show this part|planned/i);
  expect(words).toContain('Do not rely on it for an allergy');
});

it('names what Nexora is built with', () => {
  const parts = [...landing.querySelectorAll('.parts dt')].map((one) => one.textContent);
  expect(parts).toEqual([
    ...['React', 'TypeScript', 'Node.js', 'Express', 'Python', 'FastAPI'],
    ...['MongoDB', 'Docker', 'Ollama', 'Whisper', 'Kokoro', 'GitHub Actions'],
  ]);
});

it('loads nothing from other servers, and lets scripts send nothing', () => {
  expect(RULES).toContain("connect-src 'none'");
  expect(RULES).toContain("default-src 'none'");
  for (const path of ['index.html', 'demo/index.html', '404.html']) {
    const loaded = pageOf(path).querySelectorAll(
      'script[src], img, audio, link[rel=stylesheet], iframe',
    );
    for (const one of loaded) {
      expect(one.getAttribute('src') ?? one.getAttribute('href')).toMatch(/^\//);
    }
  }
});

it('has every picture, every place on the page, and the icon of the app', () => {
  for (const picture of landing.querySelectorAll('img')) {
    expect(existsSync(join(root, `public${picture.getAttribute('src')}`))).toBe(true);
    expect(picture.hasAttribute('alt')).toBe(true);
  }
  for (const link of landing.querySelectorAll('a[href^="#"]')) {
    expect(landing.querySelector(link.getAttribute('href')!)).not.toBeNull();
  }
  expect(readdirSync(join(root, 'public'))).toContain('preview.png');
  expect(read('public/icon.svg')).toBe(read('../web/public/icon.svg'));
});
