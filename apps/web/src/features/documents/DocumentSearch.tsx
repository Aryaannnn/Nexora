import type { SearchProgress, SearchResult } from '@assistant/contracts';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Button, LINK } from '../../components/controls';
import { messageFor } from '../../shared/http';
import { unitOf } from './describe';
import { useSearch } from './use-documents';

/** Searches inside the files. The question is kept for the "back" button. */
export function DocumentSearch({ progress }: { progress?: SearchProgress }) {
  const { state } = useLocation() as { state: { question?: string } | null };
  const asked = state?.question ?? '';
  const [text, setText] = useState(asked);
  const navigate = useNavigate();
  const { data, error, isFetching, refetch } = useSearch(asked);
  const isIncomplete = progress?.documents.some(({ hasFailed }) => !hasFailed);

  function search() {
    const question = text.trim();
    if (question && question === asked) void refetch();
    else void navigate('.', { state: { question }, replace: true });
  }

  return (
    <section aria-label="Search in your documents" className="mt-7">
      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          search();
        }}
        className="glass-float flex items-center gap-2 rounded-2xl p-2 pl-5"
      >
        <input
          aria-label="What are you looking for?"
          placeholder="Search inside your files"
          value={text}
          maxLength={300}
          onChange={(event) => setText(event.target.value)}
          className="min-w-0 flex-1 bg-transparent py-2 text-[1.05rem] outline-none placeholder:text-soft"
        />
        <Button type="submit" kind="primary" icon={Search} disabled={!text.trim()}>
          Search
        </Button>
      </form>

      <div aria-live="polite">
        {asked && isFetching && <p className="mt-4 text-soft">Searching…</p>}
        {asked && !isFetching && error && (
          <p role="alert" className="mt-4 text-bad">
            {messageFor(error)}
          </p>
        )}
        {asked && !isFetching && !error && data && (
          <>
            {data.problem && (
              <p className="mt-4 text-warn">
                Searched by words only. <ProblemHelp {...data} />
              </p>
            )}
            {isIncomplete && (
              <p className="mt-4 text-sm text-soft">
                Some files are still being prepared, so something may be missing here.
              </p>
            )}
            {data.results.length === 0 ? (
              <p className="mt-4">
                Nothing in your documents fits well.{' '}
                <span className="text-soft">Try other words.</span>
              </p>
            ) : (
              <>
                <p className="mt-4 text-sm text-soft">
                  The closest places in your files. They may not contain the answer.
                </p>
                <ol aria-label="Results" className="mt-3 flex flex-col gap-3">
                  {data.results.map((result) => (
                    <Result key={`${result.documentId} ${result.page}`} result={result} />
                  ))}
                </ol>
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function Result({ result }: { result: SearchResult }) {
  const { documentId, name, page, text } = result;
  return (
    <li className="glass rounded-2xl p-4">
      <Link to={`/documents/${documentId}?from=${page}`} className={LINK}>
        <span className="[overflow-wrap:anywhere]">{name}</span>, {unitOf(result)} {page}
      </Link>
      {/* Plain text, like everything that comes from a file. */}
      <p className="mt-1.5 line-clamp-5 text-sm leading-relaxed [overflow-wrap:anywhere] text-soft">
        {text}
      </p>
    </li>
  );
}

/** What the person can do so that searching by meaning works. */
export function ProblemHelp(props: Pick<SearchProgress, 'problem' | 'model'>) {
  if (props.problem === 'ollama-down') return <>Open the Ollama app on this computer.</>;
  return (
    <>
      The model for searching by meaning is missing. Run this command:{' '}
      <code className="rounded-md bg-white/8 px-1.5 py-0.5">
        ollama pull {props.model}
      </code>
    </>
  );
}
