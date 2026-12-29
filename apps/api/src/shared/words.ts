const SMALL_WORDS = new Set(['a', 'an', 'the', 'my', 'to', 'some', 'task']);

/** The words that matter, in small letters and without punctuation. */
export function wordsOf(text: string): string[] {
  const all =
    text
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const important = all.filter((word) => !SMALL_WORDS.has(word));
  return important.length > 0 ? important : all;
}

/** "watered" and "water" become the same. Only for comparing, never to show. */
export const stemOf = (word: string) =>
  word.length > 4 ? word.replace(/(ing|ed|es|s|e)$/, '') : word;
