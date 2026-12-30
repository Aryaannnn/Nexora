import type { SpokenSentence } from '@assistant/contracts';
import type { Nodes } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';

// About ten minutes of speech.
const MOST_LETTERS = 9000;
// The voice begins when the first sentence is ready, so that one is shorter.
const FIRST_LETTERS = 120;
const SENTENCE_LETTERS = 240;
// While one part is heard, the next one is made. A long one after a short one would come
// too late. After a few parts there is enough sound in stock.
const EARLY_PARTS = 4;
const GROWTH = 1.5;
const EARLY_LETTERS = 80;
// Kokoro sounds strange with only one or two words.
const SHORT = 20;

const NUMBERS = /\s*\[\s*\d{1,3}(?:\s*[,;]\s*\d{1,3})*\s*\]/g;
const PICTURES =
  /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u200d|\ufe0f|\u20e3/gu;
const HINDI = /\p{Script=Devanagari}/u;
const SAYABLE = /[\p{Script=Latin}\p{Script=Devanagari}\p{N}]/u;
/** A name such as `print` or `npm run dev`. Anything longer or stranger is code. */
const SIMPLE_CODE = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,30}$/u;

/**
 * What one can say of an answer, sentence by sentence. Code, tables, pictures, web
 * addresses and the numbers of sources are left out. The words of a link stay.
 */
export function spokenText(markdown: string): {
  sentences: SpokenSentence[];
  /** True if the answer was too long to take all of it. */
  isCut: boolean;
} {
  const tree = fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });
  const sentences: SpokenSentence[] = [];
  let letters = 0;
  for (const block of blocksOf(tree)) {
    for (const sentence of sentencesOf(block)) {
      let rest = sentence;
      while (rest) {
        const last = sentences.at(-1);
        const early = last
          ? Math.max(EARLY_LETTERS, last.text.length * GROWTH)
          : FIRST_LETTERS;
        const isEarly = sentences.length < EARLY_PARTS;
        const [text, later] = cut(rest, isEarly ? early : SENTENCE_LETTERS);
        rest = later;
        if (!SAYABLE.test(text)) continue;
        letters += text.length;
        if (letters > MOST_LETTERS) return { sentences, isCut: true };
        sentences.push({ text, language: HINDI.test(text) ? 'hi' : 'en' });
      }
    }
  }
  return { sentences, isCut: false };
}

/** Paragraphs, titles and the points of a list: after each of them comes a pause. */
function blocksOf(node: Nodes): string[] {
  switch (node.type) {
    case 'code':
    case 'table':
    case 'html':
    case 'definition':
    case 'footnoteDefinition':
      return [];
    case 'paragraph':
    case 'heading':
      return wordsOf(node).split('\n');
    default:
      return 'children' in node ? node.children.flatMap(blocksOf) : [];
  }
}

function wordsOf(node: Nodes): string {
  switch (node.type) {
    case 'text':
      return node.value.replace(NUMBERS, '').replace(PICTURES, '');
    case 'inlineCode':
      return SIMPLE_CODE.test(node.value) ? node.value : '';
    case 'break':
      return '\n';
    case 'link': {
      const words = node.children.map(wordsOf).join('');
      return isAddress(words, node.url) ? '' : words;
    }
    case 'html':
    case 'image':
    case 'imageReference':
    case 'footnoteReference':
      return '';
    default:
      return 'children' in node ? node.children.map(wordsOf).join('') : '';
  }
}

/** A link whose words are only its address again. */
const isAddress = (words: string, url: string) =>
  /^(https?:\/\/|www\.|mailto:)/i.test(words) || url === `mailto:${words}`;

const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });

function sentencesOf(block: string): string[] {
  const isHindi = HINDI.test(block);
  const text = block
    // The voice would say "k m slash h". The weather tool uses this unit.
    .replace(
      /(\d)\s*km\/h\b/g,
      `$1 ${isHindi ? 'किलोमीटर प्रति घंटा' : 'kilometers per hour'}`,
    )
    .replace(/\(\s*\)/g, '') // Where an address was.
    .replace(/\s+/g, ' ')
    .replace(/ ([.,;:!?।])/g, '$1')
    .trim();
  if (!text) return [];
  // Without a sign at the end, a title would run into the next sentence.
  const ended = /[.!?…:;।"”')]$/.test(text) ? text : `${text}.`;
  const found = [...segmenter.segment(ended)].map(({ segment }) => segment.trim());
  const joined: string[] = [];
  for (const sentence of found) {
    const last = joined.at(-1);
    if (last && (last.length < SHORT || sentence.length < SHORT)) {
      if (last.length + sentence.length < FIRST_LETTERS) {
        joined[joined.length - 1] = `${last} ${sentence}`;
        continue;
      }
    }
    joined.push(sentence);
  }
  return joined;
}

/**
 * Cuts the beginning off a long sentence. Up to `wanted` letters it cuts only where one
 * would breathe. Without such a place, the part may have the full length.
 */
function cut(sentence: string, wanted: number): [start: string, rest: string] {
  const most = Math.min(wanted, SENTENCE_LETTERS);
  if (sentence.length <= most) return [sentence, ''];
  const start = sentence.slice(0, most);
  const pauses = [', ', '; ', ': ', ' – ', ' — '].map((one) => start.lastIndexOf(one));
  const pause = Math.max(...pauses);
  let end = pause + 1;
  if (pause < SHORT) {
    if (sentence.length <= SENTENCE_LETTERS) return [sentence, ''];
    const longest = sentence.slice(0, SENTENCE_LETTERS);
    end = longest.lastIndexOf(' ') > 0 ? longest.lastIndexOf(' ') : SENTENCE_LETTERS;
  }
  const whole = (text: string) => text.replace(/\p{Surrogate}/gu, '').trim();
  return [whole(sentence.slice(0, end)), whole(sentence.slice(end))];
}
