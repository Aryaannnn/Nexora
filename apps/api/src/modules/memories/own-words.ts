import type { Memory } from '@assistant/contracts';
import { stemOf, wordsOf } from '../../shared/words.js';

// Recognised in English only. In other languages it depends on the model.
const POLITE =
  /^(?:(?:hey|hi|hello|ok|okay|nexora|please|can you|could you|also|and)[\s,!]+)*/i;
const REMEMBER = /^(?:remember|don['’]?t forget)\b/i;
const THAT = /^\s*(?:that\b|this\s*:|[:,])\s*[:,]?\s*/i;
const ABOUT_THEM = /^\s+(?=(?:i|i['’]\w+|my|we|we['’]\w+|our)\b)/i;
/** "I am vegetarian. Please remember that." */
const REMEMBER_BEFORE =
  /^(.*?)[\s,;–-]*\b(?:please\s+)?remember (?:that|this|it)(?:,? please)?$/i;
const FORGET =
  /^(?:(?:forget|stop remembering)\b|(?:delete|remove|erase)\b.*\bmemor(?:y|ies)\b)/i;
// In a long text, "remember that" is probably not said to Nexora.
const SHORT_MESSAGE = 1000;

/** What the person asked to remember, in their own words. Undefined if they did not ask. */
export function toRemember(message: string): string | undefined {
  const all = sentencesOf(message);
  for (const [index, sentence] of all.entries()) {
    if (index > 0 && message.length > SHORT_MESSAGE) break;
    const polite = POLITE.exec(sentence)?.[0] ?? '';
    const rest = sentence.slice(polite.length);
    const words = REMEMBER.exec(rest)?.[0];
    if (words) {
      const after = rest.slice(words.length);
      const start = THAT.exec(after)?.[0] ?? ABOUT_THEM.exec(after)?.[0];
      const fact = start === undefined ? '' : tidy(after.slice(start.length));
      // "Remember that time in Paris?" is a question, "Can you remember that …?" is not.
      const isQuestion = after.endsWith('?') && !/\b(?:can|could) you\b/i.test(polite);
      if (fact && !isQuestion) return fact;
    }
    const before = REMEMBER_BEFORE.exec(withoutEnd(sentence))?.[1];
    if (before !== undefined) {
      const fact = tidy(before.replace(POLITE, '')) || tidy(all[index - 1] ?? '');
      if (fact) return fact;
    }
  }
  return undefined;
}

export function wantsToForget(message: string): boolean {
  const first = sentencesOf(message)[0] ?? '';
  return FORGET.test(first.replace(POLITE, ''));
}

/**
 * Finds the part of the message that the model means, and copies it from there. So the
 * card can never show something that the person did not write. Undefined if they wrote
 * nothing like it.
 *
 * It takes the whole sentence, or cuts it where a new part with "I" or "my" begins. Fewer
 * words could turn "I do not like short answers" into its opposite.
 */
export function factFrom(message: string, quote: string): string | undefined {
  const wanted = new Set(wordsOf(quote).map(stemOf));
  let best: { sentence: string; found: Set<string> } | undefined;
  for (const sentence of sentencesOf(message)) {
    const found = new Set(
      wordsOf(sentence)
        .map(stemOf)
        .filter((one) => wanted.has(one)),
    );
    if (found.size > (best?.found.size ?? 0)) best = { sentence, found };
  }
  if (!best || best.found.size < Math.min(2, wanted.size)) return undefined;
  if (best.found.size / wanted.size < 0.6) return undefined;

  const { sentence, found } = best;
  const cuts = [...sentence.matchAll(/(?:[,;:]|\s[–—-])\s+|\s+(?=(?:and|but|so)\s)/gi)];
  const starts = [
    0,
    ...cuts
      .map((cut) => cut.index + cut[0].length)
      .filter((start) =>
        /^(?:(?:and|but|so)\s+)?(?:i|i['’]\w+|my|we|we['’]\w+|our)\b/i.test(
          sentence.slice(start),
        ),
      ),
  ];
  const ends = [...cuts.map(({ index }) => index), sentence.length];
  const parts = starts
    .flatMap((start) => ends.map((end) => sentence.slice(start, Math.max(start, end))))
    .filter((part) => {
      const stems = new Set(wordsOf(part).map(stemOf));
      return [...found].every((word) => stems.has(word));
    })
    .sort((a, b) => a.length - b.length);
  return tidy((parts[0] ?? sentence).replace(/^(?:and|but|so)\s+/i, '')) || undefined;
}

/** Only a first guess for the card. The person can choose another type there. */
export function guessType(text: string): Memory['type'] {
  if (/\b(?:project|building|working on|developing)\b/i.test(text)) return 'project';
  if (/\b(?:goal|want to|plan to|hope to|learning|preparing|aim)\b/i.test(text)) {
    return 'goal';
  }
  return /\b(?:prefer|like|love|hate|dislike|favou?rite|answers?|always|never)\b/i.test(
    text,
  )
    ? 'preference'
    : 'about-me';
}

/** The same for two texts that say the same with almost the same words. */
export const keyOf = (text: string): string => wordsOf(text).map(stemOf).join(' ');

const sentencesOf = (message: string): string[] =>
  message
    .split(/(?<=[.!?])\s+|\n+|(?<=[。！？।])/u)
    .map((sentence) => sentence.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim())
    .filter(Boolean);

const withoutEnd = (text: string) => text.replace(/[\s.!?,;:。！？।]+$/u, '');

/** One line, without the full stop, and with a capital letter at the beginning. */
function tidy(text: string): string {
  const [first = '', ...rest] = withoutEnd(text.replace(/\s+/g, ' ').trim());
  return first.toUpperCase() + rest.join('');
}
