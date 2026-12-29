import { Bookmark } from 'lucide-react';
import { Link } from 'react-router';
import { LINK } from '../../components/controls';
import { linkTo } from '../memory/types';
import { useMemories } from '../memory/use-memories';

interface GivenMemoriesProps {
  ids: string[];
  /** When the answer was written. */
  answeredAt: string;
}

/**
 * The memories that the model got with the question. Our code knows only that it gave
 * them, not whether the model used them. A deleted one is not in the list any more.
 */
export function GivenMemories({ ids, answeredAt }: GivenMemoriesProps) {
  const { data } = useMemories();
  const given = data?.filter(({ id }) => ids.includes(id)) ?? [];
  if (given.length === 0) return null;
  return (
    <details className="mt-3 text-sm text-soft">
      <summary className="w-fit cursor-pointer rounded-lg py-1.5 hover:text-ink">
        <Bookmark className="mr-1.5 inline size-4" aria-hidden="true" />
        {given.length === 1 ? '1 memory was' : `${given.length} memories were`} given to
        the model
      </summary>
      <ul aria-label="Memories that were given" className="mt-1 list-disc space-y-1 pl-5">
        {given.map(({ id, text, changedAt }) => (
          <li key={id} className="[overflow-wrap:anywhere]">
            <Link to={linkTo(id)} className={LINK}>
              {text}
            </Link>
            {changedAt && changedAt > answeredAt && ' (you changed it later)'}
          </li>
        ))}
      </ul>
      <p className="mt-1.5">We cannot know whether the model used them.</p>
    </details>
  );
}
