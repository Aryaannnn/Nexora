import { existsSync, readdirSync, readFileSync } from 'node:fs';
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

it('shows voice mode as finished, with the times from the note', () => {
  const mode = landing.querySelector('#voice-mode');
  const text = mode?.textContent?.replace(/\s+/g, ' ');
  expect(text).toContain('The demo does not show this part');
  expect(text).toContain('Your voice cannot approve anything');
  const row = read('../../docs/decisions/0015-voice-mode.md')
    .split('\n')
    .find((line) => line.startsWith('| **Together**'));
  const [, , cool, hot] = row!.split('|').map((cell) => cell.match(/\d+/g)?.at(-1));
  const shown = (when: string) =>
    mode?.querySelector(`[data-voice-mode=${when}]`)?.textContent;
  expect([shown('cool'), shown('hot')]).toEqual([cool, hot]);
  // Nothing that is planned is left. A new plan needs its own list here again.
  expect(landing.documentElement.textContent).not.toMatch(/planned/i);
});

it('shows memory as finished, and says that the demo does not have it', () => {
  const memory = landing.querySelector('#memory')?.textContent?.replace(/\s+/g, ' ');
  expect(memory).toContain('The demo does not show this part');
  expect(memory).toContain('Do not rely on it for an allergy');
});

it('shows speaking as finished, with the mistakes from the note', () => {
  const voice = landing.querySelector('#voice');
  expect(voice?.textContent).toContain('The demo does not show this part');
  const row = read('../../docs/decisions/0013-speaking.md')
    .split('\n')
    .find((line) => line.startsWith('| **small'));
  const [english, hindi] = row!.split('|').slice(4, 6);
  const shown = (language: string) =>
    voice?.querySelector(`[data-voice=${language}]`)?.textContent;
  expect(shown('en')).toBe(english?.trim());
  expect(shown('hi')).toBe(hindi?.trim());
});

it('shows listening as finished, with the times from the note', () => {
  const listen = landing.querySelector('#listen');
  expect(listen?.textContent).toContain('The demo does not show this part');
  expect(listen?.textContent).toContain('Hindi has only simple quality');
  const row = read('../../docs/decisions/0014-nexora-speaks.md')
    .split('\n')
    .find((line) => line.startsWith('| 2 sentences, English'));
  // "2.8 to 3.4 s" is "about 3".
  const about = (cell: string) => {
    const [least = 0, most = 0] = (cell.match(/[\d.]+/g) ?? []).map(Number);
    return String(Math.round((least + most) / 2));
  };
  const [, , alone, , busy] = row!.split('|');
  const shown = (when: string) =>
    listen?.querySelector(`[data-listen=${when}]`)?.textContent;
  expect(shown('alone')).toBe(about(alone!));
  expect(shown('busy')).toBe(about(busy!));
});

it('loads nothing from other servers, and lets scripts send nothing', () => {
  expect(RULES).toContain("connect-src 'none'");
  expect(RULES).toContain("default-src 'none'");
  for (const path of ['index.html', 'demo/index.html', '404.html']) {
    const loaded = pageOf(path).querySelectorAll(
      'script[src], img, link[rel=stylesheet], iframe',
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
