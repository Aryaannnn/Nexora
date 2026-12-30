import type { Document } from '@assistant/contracts';

export const MAX_BYTES = 20 * 1024 * 1024;
export const ACCEPT = '.pdf,.txt,.md';

/** Why a file could not be read, and what the person can do about it. */
export const PROBLEMS: Record<NonNullable<Document['problem']>, string> = {
  scanned:
    'No text found. This is probably a scan: pictures of pages. Nexora cannot read those yet.',
  locked: 'This PDF is locked with a password. Save a copy without one, and add that.',
  damaged: 'This file is damaged, so it cannot be opened. Try to get a new copy.',
  empty: 'There is no text in this file.',
  'too-many-pages': 'This PDF has more than 300 pages. Split it, and add the parts.',
  'too-much-text': 'There is too much text in this file. Split it, and add the parts.',
  'too-hard': 'Reading this file took too much time or memory, so it was stopped.',
  'gave-up': 'Reading this file did not work, also after several tries.',
};

export function describeSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  const megabytes = bytes / 1024 ** 2;
  return megabytes < 1
    ? `${Math.ceil(bytes / 1024)} KB`
    : `${megabytes.toFixed(1).replace('.0', '')} MB`;
}

/** Another try can end differently only here. A locked file stays locked. */
export const canRetry = ({ status, problem }: Document) =>
  status === 'failed' && (problem === 'gave-up' || problem === 'too-hard');

/** Only a PDF has real pages. The text of other files is cut into parts. */
export const unitOf = ({ kind }: Pick<Document, 'kind'>) =>
  kind === 'pdf' ? 'page' : 'part';

export function describeCount(document: Document): string | undefined {
  const { pageCount } = document;
  if (pageCount === null) return undefined;
  return `${pageCount} ${unitOf(document)}${pageCount === 1 ? '' : 's'}`;
}

export function describeEmptyPages({ pageCount, emptyPages }: Document) {
  if (!emptyPages) return undefined;
  return `${emptyPages} of ${pageCount} pages ${emptyPages === 1 ? 'has' : 'have'} no text`;
}

/**
 * Finds what is certainly wrong before anything is sent. The server checks it all again,
 * and also looks inside the file.
 */
export function findProblem({ name, size }: File): string | undefined {
  if (!/\.(pdf|txt|md)$/i.test(name)) return 'Choose a PDF, TXT or MD file.';
  if (size > MAX_BYTES) return 'This file is too big. 20 MB is the limit.';
  if (size === 0) return 'This file is empty.';
  return undefined;
}
