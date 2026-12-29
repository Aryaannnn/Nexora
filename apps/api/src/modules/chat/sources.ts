import type { ChatDocuments, ChatSource, Source } from '@assistant/contracts';
import { AppError } from '../../shared/app-error.js';
import type { DocumentsService } from '../documents/documents.service.js';

/** A place in a file as the AI service tells it. It knows the ID, but not whose it is. */
export type AiSource = Omit<ChatSource, 'type'>;

/** The files of one person, for one answer. */
export interface Shelf {
  allowed: ChatDocuments;
  /** Adds the name from our own records. Nothing comes back for a stranger's file. */
  toSource: (source: AiSource) => Source | undefined;
}

export interface Library {
  /**
   * `choice` is "auto", "all" or the ID of a file. Fails if that file is not there any
   * more, or belongs to someone else.
   */
  open: (userId: string, choice: string | undefined) => Promise<Shelf>;
  /** Of these files, those that were deleted. */
  missing: (userId: string, ids: string[]) => Promise<string[]>;
}

export function createLibrary(
  documents: Pick<DocumentsService, 'list' | 'progress'>,
): Library {
  /** Files in which a search could still miss something. */
  async function unfinishedOf(
    userId: string,
    files: Awaited<ReturnType<DocumentsService['list']>>,
  ): Promise<ChatDocuments['unfinished']> {
    if (files.length === 0) return null;
    const ids = new Set(files.map(({ id }) => id));
    const reading = files.filter(
      ({ status }) => status === 'waiting' || status === 'reading',
    ).length;
    // Without the AI service there is no answer anyway, so its error is not needed here.
    const progress = await documents.progress(userId).catch(() => undefined);
    const preparing = (progress?.documents ?? []).filter(({ documentId }) =>
      ids.has(documentId),
    );
    if (reading + preparing.length === 0) return null;
    const totals = preparing.map(({ total }) => total);
    const isClear = reading === 0 && totals.every((total) => total !== null);
    return {
      files: reading + preparing.length,
      done: preparing.reduce((sum, { done }) => sum + done, 0),
      total: isClear ? totals.reduce<number>((sum, one) => sum + (one ?? 0), 0) : null,
    };
  }

  return {
    open: async (userId, choice = 'auto') => {
      const all = await documents.list(userId);
      const isOne = choice !== 'auto' && choice !== 'all';
      const files = isOne ? all.filter(({ id }) => id === choice) : all;
      if (isOne && files.length === 0) {
        throw new AppError(
          409,
          'FILE_GONE',
          'The file you chose for this question was deleted. Choose another one, and ask again in a new message.',
        );
      }
      const known = new Map(files.map((file) => [file.id, file]));
      return {
        allowed: {
          userId,
          documentId: isOne ? choice : null,
          mustSearch: choice !== 'auto',
          files: all.length,
          unfinished: await unfinishedOf(userId, files),
        },
        toSource: ({ number, documentId, page, quote }) => {
          const file = known.get(documentId);
          if (!file) return undefined;
          const { name, kind } = file;
          return { number, documentId, page, name, kind, quote, isDeleted: false };
        },
      };
    },

    missing: async (userId, ids) => {
      if (ids.length === 0) return [];
      const existing = new Set((await documents.list(userId)).map(({ id }) => id));
      return ids.filter((id) => !existing.has(id));
    },
  };
}

const CODE = /(```[\s\S]*?(?:```|$)|`[^`\n]*`)/;
const NUMBERS = / *\[\s*\d{1,3}(?:\s*[,;]\s*\d{1,3})*\s*\]/g;

/**
 * Removes every number such as [1] that has no source. The AI service has done it
 * already, but it does not know about a file that was deleted a moment ago. In code,
 * "[1]" is a place in a list, so that stays.
 */
export function keepRealNumbers(text: string, sources: Source[]): string {
  const real = new Set(sources.map(({ number }) => number));
  return text
    .split(CODE)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part.replace(NUMBERS, (written) => {
            const kept = [...written.matchAll(/\d+/g)].filter(([digits]) =>
              real.has(Number(digits)),
            );
            const space = written.startsWith(' ') && kept.length > 0 ? ' ' : '';
            return space + kept.map(([digits]) => `[${digits}]`).join('');
          }),
    )
    .join('');
}
