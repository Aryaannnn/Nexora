import type {
  Memory,
  MemoryCard,
  RefusedStep,
  ToolMemoryOutcome,
  ToolSuggestMemory,
} from '@assistant/contracts';
import { randomUUID } from 'node:crypto';
import { AppError } from '../../shared/app-error.js';
import type { TaskPasses } from '../tasks/task-pass.js';
import type { MemoriesRepository } from './memories.repository.js';
import { MAX_LETTERS, MEMORY_LIMIT } from './memories.service.js';
import type { PickMemories } from './memory-picker.js';
import { factFrom, guessType, keyOf, toRemember, wantsToForget } from './own-words.js';
import { findSecret } from './secrets.js';

/** The memory of one person, open for one answer. */
export interface MemoryAccess {
  /** True if the person wrote "Remember that …". */
  mustSuggest: boolean;
  /** True if the person wrote "Forget …". */
  isForgetting: boolean;
  /** Cards for the chat, by the number of the tool in the answer. */
  cards: ReadonlyMap<number, MemoryCard>;
  /** For the receipt. */
  refused: readonly RefusedStep[];
  /** Nothing can be suggested any more, because Nexora has read a document. */
  lock: () => void;
  /** Ends the pass, and waits for work that is not finished. */
  close: () => Promise<void>;
}

/** What answering in a chat needs to know about memories. */
export interface ChatMemories {
  open: (userId: string, answerId: string, question: string) => MemoryAccess;
  pick: PickMemories;
  /** Of these memories, those that were deleted. */
  missing: (userId: string, ids: string[]) => Promise<string[]>;
}

export interface MemoryTools extends ChatMemories {
  /** Puts a suggestion on a card. This can never save it. */
  suggest: (pass: string, request: ToolSuggestMemory) => Promise<ToolMemoryOutcome>;
}

/** An answer that is being written. */
interface Visit {
  userId: string;
  question: string;
  /** What the person asked to remember, until its card is there. */
  asked: string | undefined;
  cards: Map<number, MemoryCard>;
  isLocked: boolean;
  refused: RefusedStep[];
  working: Set<Promise<unknown>>;
}

/**
 * Checks what Nexora wants to suggest. The same signed pass as for tasks says whose
 * answer it is, so the model never names a user.
 */
export function createMemoryTools(
  memories: Pick<MemoriesRepository, 'isOn' | 'list' | 'wasDeclined'>,
  passes: Pick<TaskPasses, 'verify'>,
  pick: PickMemories,
): MemoryTools {
  const visits = new Map<string, Visit>();

  /** Why this text cannot be offered, if there is a reason. */
  async function problemWith(
    { userId }: Visit,
    text: string,
  ): Promise<{ problem: MemoryCard['problem']; known?: Memory }> {
    if (!(await memories.isOn(userId))) return { problem: 'off' };
    if (findSecret(text)) return { problem: 'secret' };
    if (text.length > MAX_LETTERS) return { problem: 'too-long' };
    const all = await memories.list(userId);
    const known = all.find((memory) => keyOf(memory.text) === keyOf(text));
    if (known) return { problem: 'known', known };
    return { problem: all.length >= MEMORY_LIMIT ? 'full' : null };
  }

  async function suggest(
    visit: Visit,
    { toolId, text: quote, type }: ToolSuggestMemory,
  ): Promise<ToolMemoryOutcome['outcome']> {
    if (visit.isLocked) {
      visit.refused.push({ what: 'suggest_memory', reason: 'after-reading', count: 1 });
      return 'locked';
    }
    if (visit.cards.size > 0) return 'one-only';

    const { asked } = visit;
    visit.asked = undefined;
    const text = asked ?? factFrom(visit.question, quote);
    if (!text) return 'not-their-words';
    const { problem, known } = await problemWith(visit, text);
    if (!asked) {
      // Nobody asked for it, so without a good suggestion there is no card at all.
      if (problem) return problem;
      if (await memories.wasDeclined(visit.userId, text)) return 'declined';
    }
    if (visit.cards.size > 0) return 'one-only'; // Another request was faster.
    visit.cards.set(toolId, {
      status: problem ? 'refused' : 'waiting',
      text: problem ? '' : text, // A secret must not be copied anywhere.
      type: asked ? guessType(text) : type,
      memoryId: problem ? (known?.id ?? null) : randomUUID(),
      problem,
    });
    return problem ?? 'shown';
  }

  return {
    pick,

    open: (userId, answerId, question) => {
      const asked = toRemember(question);
      const visit: Visit = {
        ...{ userId, question, asked, isLocked: false },
        ...{ cards: new Map(), refused: [], working: new Set() },
      };
      visits.set(answerId, visit);
      return {
        mustSuggest: asked !== undefined,
        isForgetting: wantsToForget(question),
        cards: visit.cards,
        refused: visit.refused,
        lock: () => {
          visit.isLocked = true;
        },
        close: async () => {
          visits.delete(answerId);
          await Promise.allSettled(visit.working);
        },
      };
    },

    missing: async (userId, ids) => {
      if (ids.length === 0) return [];
      const existing = new Set((await memories.list(userId)).map(({ id }) => id));
      return ids.filter((id) => !existing.has(id));
    },

    suggest: async (pass, request) => {
      const holder = await passes.verify(pass);
      const visit = holder && visits.get(holder.answerId);
      if (!visit || visit.userId !== holder.userId) {
        throw new AppError(401, 'PASS_NOT_VALID', 'This pass is not valid.');
      }
      const work = suggest(visit, request);
      visit.working.add(work);
      try {
        return { outcome: await work };
      } finally {
        visit.working.delete(work);
      }
    },
  };
}
