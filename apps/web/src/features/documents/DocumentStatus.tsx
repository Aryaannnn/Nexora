import type { Document, PreparingDocument } from '@assistant/contracts';
import { RotateCw } from 'lucide-react';
import { Button } from '../../components/controls';
import { messageFor } from '../../shared/http';
import { canRetry, describeEmptyPages, PROBLEMS } from './describe';
import { useRetryDocument } from './use-documents';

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
  if (hasFailed) {
    return 'Preparing the search did not work, also after several tries. Only searching by words works for this file.';
  }
  const words = isPaused ? 'Search waits while Nexora answers' : 'Preparing search';
  return total === null ? `${words}…` : `${words}: ${done} of ${total}`;
}

/** Only there if something failed that could work the next time. */
export function RetryButton(props: {
  document: Document;
  preparing?: PreparingDocument;
}) {
  const { document, preparing } = props;
  const { mutate, isPending, error } = useRetryDocument();
  if (!canRetry(document) && !preparing?.hasFailed) return null;
  return (
    <div className="mt-3">
      <Button icon={RotateCw} disabled={isPending} onClick={() => mutate(document.id)}>
        Try again
      </Button>
      {error && (
        <p role="alert" className="mt-2 text-sm text-bad">
          {messageFor(error)}
        </p>
      )}
    </div>
  );
}
