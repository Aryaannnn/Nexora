import type { Document } from '@assistant/contracts';
import { describeEmptyPages, PROBLEMS } from './describe';

export function DocumentStatus({ document }: { document: Document }) {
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
    </span>
  );
}
