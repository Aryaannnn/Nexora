import type { Document } from '@assistant/contracts';
import { AppError } from '../../shared/app-error.js';

export type Kind = Document['kind'];

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
const KINDS: Record<string, Kind> = { '.pdf': 'pdf', '.txt': 'txt', '.md': 'md' };
const PDF_MARK = '%PDF-';
const HEAD_BYTES = 1024; // Readers accept the mark anywhere in here.

// Control characters, halves of letters, and the characters that turn text around: with
// them, a name could look as if it had another ending.
const JUNK = /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/gu;

/**
 * Makes a name safe to show. It is only a label: files are stored under a random ID, so
 * nothing in a name can lead to another folder.
 */
export function cleanName(name: string): string {
  const last = name.split(/[/\\]/).at(-1) ?? '';
  const text = last.replace(JUNK, '').trim();
  if (text.length <= 200) return text || 'Unnamed';
  const ending = /\.\w{1,5}$/.exec(text)?.[0] ?? '';
  // Cutting may split an emoji in two, so the junk goes out once more.
  return `${text.slice(0, 199 - ending.length).replace(JUNK, '')}…${ending}`;
}

export function kindOf(name: string): Kind {
  const kind = KINDS[/\.[^.]*$/.exec(name.toLowerCase())?.[0] ?? ''];
  if (kind) return kind;
  throw new AppError(415, 'WRONG_FILE_TYPE', 'Choose a PDF, TXT or MD file.');
}

export const tooBig = () =>
  new AppError(413, 'FILE_TOO_BIG', 'This file is too big. 20 MB is the limit.');

/**
 * Looks at the real content while a file arrives, piece by piece. The name and what the
 * browser says about the type can both be wrong.
 */
export function createContentCheck(kind: Kind) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let head = Buffer.alloc(0);
  let size = 0;

  function checkText(piece?: Uint8Array): void {
    let text: string;
    try {
      text = piece ? decoder.decode(piece, { stream: true }) : decoder.decode();
    } catch {
      throw notText();
    }
    if (text.includes('\0')) throw notText();
  }

  return {
    add: (piece: Buffer): void => {
      size += piece.length;
      if (size > MAX_FILE_BYTES) throw tooBig();
      if (head.length < HEAD_BYTES) {
        head = Buffer.concat([head, piece]).subarray(0, HEAD_BYTES);
      }
      if (kind !== 'pdf') checkText(piece);
    },
    /** Call it after the last piece. Returns the size in bytes. */
    end: (): number => {
      if (size === 0) throw new AppError(400, 'EMPTY_FILE', 'This file is empty.');
      const isPdf = head.includes(PDF_MARK);
      if (kind === 'pdf' && !isPdf) throw notPdf();
      if (kind !== 'pdf') {
        checkText();
        if (head.toString('latin1').startsWith(PDF_MARK)) throw notText();
      }
      return size;
    },
  };
}

const notPdf = () =>
  new AppError(
    415,
    'NOT_A_PDF',
    'The name says PDF, but the content is something else. Check the file.',
  );

const notText = () =>
  new AppError(
    415,
    'NOT_A_TEXT',
    'This is not a plain text file. If it is one, save it again as UTF-8.',
  );
