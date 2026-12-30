import type { Document } from '@assistant/contracts';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { Button, buttonLook, LINK } from '../../components/controls';
import { messageFor } from '../../shared/http';
import { DeleteDocumentDialog } from './DeleteDocumentDialog';
import { describeCount, unitOf } from './describe';
import { DocumentStatus, RetryButton } from './DocumentStatus';
import { useDocument, useDocumentText } from './use-documents';

const PAGES_AT_ONCE = 20; // The AI service sends this many.

export function DocumentPage() {
  const { documentId = '' } = useParams();
  const { data: document, error, isPending } = useDocument(documentId);
  const [isDeleting, setIsDeleting] = useState(false);
  const navigate = useNavigate();

  return (
    <div className="mx-auto max-w-3xl px-4 py-7 sm:px-8 sm:py-10">
      <Link to="/documents" className={`${LINK} inline-flex items-center gap-1.5`}>
        <ArrowLeft className="size-4" aria-hidden="true" />
        My documents
      </Link>
      {isPending && <p className="py-8 text-soft">Loading…</p>}
      {error && (
        <p role="alert" className="py-8 text-bad">
          {messageFor(error)}
        </p>
      )}
      {document && (
        <>
          <header className="mt-4 flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1 basis-64">
              <h1 className="text-2xl leading-tight font-semibold tracking-tight [overflow-wrap:anywhere]">
                {document.name}
              </h1>
              <p className="mt-1.5 text-sm">
                <DocumentStatus document={document} />
                <span className="text-soft">
                  {document.pageCount !== null && ` · ${describeCount(document)}`}
                </span>
              </p>
              <RetryButton document={document} />
            </div>
            <Button kind="danger" icon={Trash2} onClick={() => setIsDeleting(true)}>
              Delete
            </Button>
          </header>
          {document.status === 'ready' && <Text document={document} />}
        </>
      )}
      {document && isDeleting && (
        <DeleteDocumentDialog
          document={document}
          onClose={() => setIsDeleting(false)}
          onDeleted={() => void navigate('/documents', { replace: true })}
        />
      )}
    </div>
  );
}

function Text({ document }: { document: Document }) {
  const [address] = useSearchParams();
  const asked = Number(address.get('from'));
  const first = Number.isInteger(asked) && asked > 0 ? asked : 1;
  const { data, error, isPending, refetch } = useDocumentText(document.id, first, true);
  const unit = unitOf(document);

  // "Next" is at the bottom, but reading goes on at the top.
  const top = useRef<HTMLDivElement>(null);
  const shown = useRef(first);
  useLayoutEffect(() => {
    if (isPending || shown.current === first) return;
    shown.current = first;
    top.current?.scrollIntoView();
  }, [first, isPending]);

  if (isPending) return <p className="py-8 text-soft">Loading the text…</p>;
  if (error) {
    return (
      <div role="alert" className="py-8">
        <p className="text-bad">{messageFor(error)}</p>
        <Button className="mt-3" onClick={() => void refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  const last = data.pages.at(-1)?.number ?? 0;
  const before = Math.max(1, first - PAGES_AT_ONCE);
  return (
    <div ref={top}>
      {data.pages.length === 0 && (
        <p className="py-8 text-soft">There is no such {unit}.</p>
      )}
      {data.pages.map(({ number, text }) => (
        <section key={number} aria-label={`${unit} ${number}`} className="mt-7">
          <h2 className="border-b border-line pb-1.5 text-sm text-soft first-letter:uppercase">
            {unit} {number}
          </h2>
          {/* Shown as plain text. Whatever a file contains, it never becomes HTML. */}
          <p className="mt-3 leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">
            {text || <span className="text-soft">No text on this page.</span>}
          </p>
        </section>
      ))}
      {(first > 1 || last < data.total) && (
        <nav aria-label="More text" className="mt-9 flex justify-between gap-3">
          {first > 1 ? (
            <Link to={`?from=${before}`} className={buttonLook('quiet')}>
              Previous
            </Link>
          ) : (
            <span />
          )}
          {last > 0 && last < data.total && (
            <Link to={`?from=${last + 1}`} className={buttonLook('quiet')}>
              Next
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
