import type { Source } from '@assistant/contracts';
import { Link } from 'react-router';
import { LINK } from '../../components/controls';
import { unitOf } from '../documents/describe';

export const placeOf = ({ documentId, page }: Source) =>
  `/documents/${documentId}?from=${page}`;

/** The places in the files that an answer uses. Our code made this list, not the AI. */
export function Sources({ sources }: { sources: Source[] }) {
  return (
    <section aria-label="Sources" className="mt-4 border-t border-line pt-3">
      <h3 className="text-sm font-semibold">Sources</h3>
      <ol className="mt-2 flex flex-col gap-2.5 text-sm">
        {sources.map((source) => {
          const { number, name, page, quote, isDeleted } = source;
          const title = (
            <>
              <span className="[overflow-wrap:anywhere]">{name}</span>, {unitOf(source)}{' '}
              {page}
            </>
          );
          return (
            <li key={number} className="flex gap-2">
              <span className="shrink-0 text-soft">[{number}]</span>
              <div className="min-w-0">
                {isDeleted ? (
                  <>
                    {title}. <span className="text-warn">This file was deleted.</span>
                  </>
                ) : (
                  <Link to={placeOf(source)} className={LINK}>
                    {title}
                  </Link>
                )}
                {/* Plain text, like everything that comes from a file. */}
                {quote && (
                  <p className="mt-0.5 [overflow-wrap:anywhere] text-soft">“{quote}”</p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
