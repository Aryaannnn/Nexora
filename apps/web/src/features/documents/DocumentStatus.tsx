import type { Document, PreparingDocument } from '@assistant/contracts';
import { describeEmptyPages, PROBLEMS } from './describe';

export function DocumentStatus(props: {
  document: Document;
  /** Only while the file is not fully searchable. */
  preparing?: PreparingDocument;
  isPaused?: boolean;
}) {
  const { document, preparing, isPaused } = props;
  const { status, problem } = document;
  if (status === 'waiting') return <span className="text-soft">Waiting…</span>;
  if (status === 'reading') return <span className="text-cyan">Reading…</span>;
  if (status === 'failed') {
    return <span className="text-bad">{PROBLEMS[problem ?? 'gave-up']}</span>;
  }
  const note = describeEmptyPages(document);
  return (
    <span>
      <span className="text-good">Ready</span>
      {note && <span className="text-warn"> · {note}</span>}
      {preparing && (
        <span className="block text-soft">{describePreparing(preparing, isPaused)}</span>
      )}
    </span>
  );
}

function describePreparing(
  { done, total, hasFailed }: PreparingDocument,
  isPaused = false,
) {
  if (hasFailed) return 'Only searching by words works for this file.';
  const words = isPaused ? 'Search waits while Nexora answers' : 'Preparing search';
  return total === null ? `${words}…` : `${words}: ${done} of ${total}`;
}
