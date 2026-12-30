import type { Document, PreparingDocument } from '@assistant/contracts';
import { FileText, ScrollText, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Button, IconButton, LINK, SearchField } from '../../components/controls';
import { messageFor } from '../../shared/http';
import { DeleteDocumentDialog } from './DeleteDocumentDialog';
import { describeCount, describeSize } from './describe';
import { DocumentSearch, ProblemHelp } from './DocumentSearch';
import { DocumentStatus, RetryButton } from './DocumentStatus';
import { UploadArea } from './UploadArea';
import { useDocuments, useSearchProgress } from './use-documents';

/** The public demo puts a note in the place of "upload", so nobody adds a private file. */
export function DocumentsPage({ upload = <UploadArea /> }: { upload?: ReactNode }) {
  const { data: documents, error, isPending, refetch } = useDocuments();
  const { data: progress } = useSearchProgress(documents);
  const [search, setSearch] = useState('');
  const [toDelete, setToDelete] = useState<Document>();
  const isPreparing = progress?.documents.some(({ hasFailed }) => !hasFailed);
  const isWaiting = isPreparing || documents?.some(({ status }) => status === 'waiting');
  const wanted = search.trim().toLowerCase();
  const shown = documents?.filter(({ name }) => name.toLowerCase().includes(wanted));

  return (
    <div className="mx-auto max-w-5xl px-4 py-7 sm:px-8 sm:py-10">
      <h1 className="text-[1.9rem] leading-tight font-semibold tracking-tight">
        My documents
      </h1>
      <p className="mt-1.5 text-soft">
        Add files, search in them, and ask Nexora about them in a chat.
      </p>

      {documents && documents.length > 0 && <DocumentSearch progress={progress} />}

      {upload}

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Files</h2>
        <div className="w-full sm:w-72">
          <SearchField label="Find a file by name" value={search} onChange={setSearch} />
        </div>
      </div>

      {error && (
        <div role="alert" className="mt-6">
          <p className="text-bad">{messageFor(error)}</p>
          <Button className="mt-3" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      )}
      {progress && isWaiting && !progress.isQueueWorking && (
        <p role="status" className="mt-4 text-warn">
          The background work is off, so new files wait. They are safe and go on by
          themselves later. Chat, finished files and searching in them still work.{' '}
          <Link to="/status" className={LINK}>
            See what is missing
          </Link>
        </p>
      )}
      {progress && isPreparing && progress.isQueueWorking && progress.problem && (
        <p role="status" className="mt-4 text-warn">
          Preparing your files waits. <ProblemHelp {...progress} />
        </p>
      )}
      {isPending && <p className="py-10 text-center text-soft">Loading your files…</p>}
      {shown?.length === 0 && (
        <p className="py-10 text-center text-soft">
          {documents?.length === 0
            ? 'No files yet. Add your first one above.'
            : 'No file matches.'}
        </p>
      )}
      <ul
        aria-label="Files"
        className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 xl:grid-cols-3"
      >
        {shown?.map((document) => (
          <DocumentCard
            key={document.id}
            document={document}
            preparing={progress?.documents.find((one) => one.documentId === document.id)}
            isPaused={progress?.isPaused}
            onDelete={() => setToDelete(document)}
          />
        ))}
      </ul>

      {toDelete && (
        <DeleteDocumentDialog
          document={toDelete}
          onClose={() => setToDelete(undefined)}
          onDeleted={() => setToDelete(undefined)}
        />
      )}
    </div>
  );
}

function DocumentCard(props: {
  document: Document;
  preparing?: PreparingDocument;
  isPaused?: boolean;
  onDelete: () => void;
}) {
  const { document } = props;
  const { id, name, kind, size, status } = document;
  const isPdf = kind === 'pdf';
  const Icon = isPdf ? FileText : ScrollText;
  const facts = [kind.toUpperCase(), describeSize(size), describeCount(document)];

  return (
    <li className="glass flex flex-col rounded-2xl p-4">
      <div className="flex items-start gap-3">
        <span
          className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${
            isPdf ? 'bg-bad/14 text-bad' : 'bg-violet/16 text-violet'
          }`}
        >
          <Icon className="size-5.5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium" title={name}>
            {status === 'ready' ? (
              <Link to={`/documents/${id}`} className="hover:underline">
                {name}
              </Link>
            ) : (
              name
            )}
          </p>
          <p className="text-sm text-soft">{facts.filter(Boolean).join(', ')}</p>
        </div>
        <IconButton
          icon={Trash2}
          size="small"
          label={`Delete ${name}`}
          onClick={props.onDelete}
        />
      </div>
      <p className="mt-4 min-h-6 text-sm">
        <DocumentStatus {...props} />
      </p>
      <RetryButton {...props} />
    </li>
  );
}
