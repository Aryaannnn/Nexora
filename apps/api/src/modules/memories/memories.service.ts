import type { AddMemory, ChangeMemory, Memory } from '@assistant/contracts';
import { AppError } from '../../shared/app-error.js';
import type { MemoriesRepository } from './memories.repository.js';
import { keyOf } from './own-words.js';
import { findSecret } from './secrets.js';

/** Few enough that a person can still read through all of them. */
export const MEMORY_LIMIT = 200;
export const MAX_LETTERS = 300;

export interface MemoriesService {
  list: (userId: string) => Promise<Memory[]>;
  add: (userId: string, memory: AddMemory) => Promise<Memory>;
  /** Saves a suggestion that the person said yes to. The same ID is saved only once. */
  save: (userId: string, memory: AddMemory & { id: string }) => Promise<Memory>;
  /** Undoes `save`, for a "No thanks" that was faster. */
  undo: (userId: string, id: string) => Promise<void>;
  /** This text must not be suggested again. */
  decline: (userId: string, text: string) => Promise<void>;
  change: (userId: string, id: string, changes: ChangeMemory) => Promise<Memory>;
  delete: (userId: string, id: string) => Promise<void>;
  deleteAll: (userId: string) => Promise<void>;
  isOn: (userId: string) => Promise<boolean>;
  setOn: (userId: string, isOn: boolean) => Promise<void>;
}

/**
 * What a person does with their memories. While the switch is off nothing can be written,
 * but seeing and deleting always work: the memories still belong to the person.
 */
export function createMemoriesService(
  memories: MemoriesRepository,
  /** Removes a memory, or all if no ID is given, from the cards and links in old chats. */
  forgetInChats: (userId: string, id?: string) => Promise<void>,
): MemoriesService {
  async function requireOn(userId: string): Promise<void> {
    if (await memories.isOn(userId)) return;
    throw new AppError(409, 'MEMORY_OFF', 'Memory is off. Turn it on to change this.');
  }

  async function add(userId: string, memory: AddMemory & { id?: string }) {
    await requireOn(userId);
    refuseSecrets(memory.text);
    const added = await memories.add(userId, memory, MEMORY_LIMIT);
    if (added) return added;
    throw new AppError(
      409,
      'TOO_MANY_MEMORIES',
      `You have ${MEMORY_LIMIT} memories, so that you can still check them all. Delete one first.`,
    );
  }

  return {
    list: memories.list,
    add,

    save: async (userId, memory) => {
      await requireOn(userId);
      // A second memory with the same words would help nobody.
      const known = (await memories.list(userId)).find(
        ({ text }) => keyOf(text) === keyOf(memory.text),
      );
      return known ?? add(userId, memory);
    },

    undo: async (userId, id) => {
      await memories.delete(userId, id);
    },

    decline: memories.decline,

    change: async (userId, id, changes) => {
      await requireOn(userId);
      if (changes.text !== undefined) refuseSecrets(changes.text);
      const changed = await memories.change(userId, id, changes);
      if (!changed) throw notFound();
      return changed;
    },

    delete: async (userId, id) => {
      const wasThere = await memories.delete(userId, id);
      // Also if it was gone already: an earlier try may have stopped before this.
      await forgetInChats(userId, id);
      if (!wasThere) throw notFound();
    },

    deleteAll: async (userId) => {
      await memories.deleteAll(userId);
      await forgetInChats(userId);
    },
    isOn: memories.isOn,
    setOn: memories.setOn,
  };
}

/** Says what kind of secret it is, and never repeats the text. */
function refuseSecrets(text: string): void {
  const secret = findSecret(text);
  if (!secret) return;
  throw new AppError(
    400,
    'LOOKS_LIKE_A_SECRET',
    `This looks like it contains ${secret}, so it was not saved. Memories are stored as plain text. Keep secrets in a password manager.`,
  );
}

/** Someone else's memory gets the same answer as one that never existed. */
const notFound = () =>
  new AppError(404, 'MEMORY_NOT_FOUND', 'This memory does not exist.');
