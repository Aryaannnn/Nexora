import type { Memory, MemoryEmbeddings } from '@assistant/contracts';
import { stemOf, wordsOf } from '../../shared/words.js';
import type { MemoriesRepository } from './memories.repository.js';

// The model can see little at once, so memories take room away from the chat itself.
export const MOST_GIVEN = 8;
export const MOST_TOKENS = 320; // The sentence around them takes up to 90 more.
// A longer question needs the room for itself.
const QUESTION_BYTES = 8700;
const PREFERENCES_FIRST = 3;
// Below this similarity, a memory is about something else. Measured with evals/memory.py.
const MIN_SIMILARITY = 0.25;
const AT_ONCE = 16;
const PREPARE_MS = 30_000;
const QUESTION_LETTERS = 1000;

/** Asks the AI service for embeddings. Gives nothing if that does not work now. */
export type EmbedMemories = (
  question: string,
  texts: string[],
  stopped: AbortSignal,
) => Promise<MemoryEmbeddings | undefined>;

/** Chooses the memories for one answer. Fails only if nobody wants the answer any more. */
export type PickMemories = (
  userId: string,
  question: string,
  stopped: AbortSignal,
) => Promise<Picked>;

export interface Picked {
  memories: Memory[];
  /** True if nothing was left out. Then the next question gets the same ones. */
  isComplete: boolean;
}

export function createMemoryPicker(
  memories: Pick<MemoriesRepository, 'isOn' | 'list' | 'vectors' | 'setVector'>,
  embed: EmbedMemories,
): PickMemories {
  /** How well each memory fits the question. Missing means that it does not fit. */
  async function score(
    userId: string,
    question: string,
    all: Memory[],
    stopped: AbortSignal,
  ): Promise<Map<string, number>> {
    const saved = await memories.vectors(userId);
    const missing = all.filter(({ id }) => !saved.has(id));
    const scores = new Map<string, number>();
    const compare = (id: string, asked: number[], vector: number[]) => {
      const similarity = vector.reduce((sum, one, at) => sum + one * (asked[at] ?? 0), 0);
      scores.set(id, similarity >= MIN_SIMILARITY ? similarity : 0);
    };

    // Each memory is prepared once, and the numbers are kept with it. So this takes
    // longer only the first time.
    const text = question.slice(0, QUESTION_LETTERS);
    const deadline = Date.now() + PREPARE_MS;
    let isFirst = true;
    while (isFirst || (missing.length > 0 && Date.now() < deadline)) {
      const next = missing.splice(0, AT_ONCE);
      const found = await embed(
        text,
        next.map((memory) => memory.text),
        stopped,
      );
      stopped.throwIfAborted();
      if (!found) break;
      for (const [index, memory] of next.entries()) {
        const vector = found.texts[index];
        if (!vector) continue;
        compare(memory.id, found.question, vector);
        await memories.setVector(userId, memory, { model: found.model, vector });
      }
      if (isFirst) {
        for (const memory of all) {
          const old = saved.get(memory.id);
          if (!old) continue;
          // The numbers of another embedding model mean something else.
          if (old.model === found.model) compare(memory.id, found.question, old.vector);
          else missing.push(memory);
        }
      }
      isFirst = false;
    }

    // Without embeddings, at least the same words must be there.
    const words = new Set(
      wordsOf(question)
        .map(stemOf)
        .filter(({ length }) => length > 2),
    );
    for (const memory of all) {
      if (scores.has(memory.id)) continue;
      const same = new Set(
        wordsOf(memory.text)
          .map(stemOf)
          .filter((one) => words.has(one)),
      );
      scores.set(memory.id, Math.min(0.5, same.size * 0.25));
    }
    return scores;
  }

  return async (userId, question, stopped) => {
    if (Buffer.byteLength(question) > QUESTION_BYTES) return NOTHING;
    if (!(await memories.isOn(userId))) return NOTHING;
    const active = (await memories.list(userId)).filter(({ isPaused }) => !isPaused);
    if (active.length <= MOST_GIVEN && tokensOf(active) <= MOST_TOKENS) {
      return { memories: active, isComplete: true };
    }

    const scores = await score(userId, question, active, stopped);
    const best = active
      .filter(({ id }) => (scores.get(id) ?? 0) > 0)
      .sort((a, b) => (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0));
    // "Short answers, please" is about every question, but means the same as none.
    const preferences = active.filter(({ type }) => type === 'preference');
    const first = preferences.slice(0, PREFERENCES_FIRST);

    const chosen: Memory[] = [];
    for (const memory of [...first, ...best]) {
      if (chosen.length === MOST_GIVEN) break;
      if (chosen.includes(memory) || tokensOf([...chosen, memory]) > MOST_TOKENS)
        continue;
      chosen.push(memory);
    }
    return { memories: chosen, isComplete: false };
  };
}

const NOTHING: Picked = { memories: [], isComplete: true };

/** The same careful guess as in the AI service: one token for three bytes. */
const tokensOf = (all: Memory[]) =>
  all.reduce((sum, { text }) => sum + Math.floor(Buffer.byteLength(text) / 3) + 3, 0);
