import { FileSearch } from 'lucide-react';
import { useState } from 'react';
import { useDocuments } from '../documents/use-documents';

/**
 * Where Nexora should look for the next question: "auto", "all" or the ID of a file.
 * `usual` is the choice until the person makes one.
 */
export function useDocumentChoice(usual = 'auto') {
  const { data: files } = useDocuments();
  const [chosen, setChosen] = useState<string>();
  const wanted = chosen ?? usual;
  const isGone =
    !['auto', 'all'].includes(wanted) && files && !files.some(({ id }) => id === wanted);
  return { choice: isGone ? 'auto' : wanted, setChoice: setChosen };
}

/** Shows nothing to someone without files. */
export function DocumentPicker(props: {
  choice: string;
  onChoose: (choice: string) => void;
}) {
  const { data: files } = useDocuments();
  const usable = files?.filter(({ status }) => status !== 'failed') ?? [];
  if (usable.length === 0) return null;
  return (
    <label className="mt-2 flex w-fit max-w-full items-center gap-2 px-3 text-sm text-soft">
      <FileSearch className="size-4 shrink-0" aria-hidden="true" />
      <span className="shrink-0">Look in</span>
      <select
        value={props.choice}
        onChange={(event) => props.onChoose(event.target.value)}
        className="min-h-9 min-w-0 truncate rounded-lg border border-line bg-side px-2 text-ink"
      >
        <option value="auto">Automatic: Nexora decides</option>
        <option value="all">All my files</option>
        {usable.map(({ id, name, status }) => (
          <option key={id} value={id}>
            {status === 'ready' ? name : `${name} (still being read)`}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Reminds the person where a question looks, because every new answer to it does too. */
export function ChosenDocuments({ choice }: { choice: string }) {
  const { data: files } = useDocuments();
  const name =
    choice === 'all'
      ? 'all your files'
      : (files?.find(({ id }) => id === choice)?.name ??
        (files ? 'a file that was deleted' : 'one file'));
  return (
    <p className="flex max-w-full items-center gap-1.5 px-2 text-xs text-soft">
      <FileSearch className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">Looks in {name}</span>
    </p>
  );
}
