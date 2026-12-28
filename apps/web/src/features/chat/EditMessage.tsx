import { useId, useState, type FormEvent } from 'react';
import { Button } from '../../components/controls';

interface EditMessageProps {
  content: string;
  /** How many messages come after this one. Editing removes them. */
  laterMessages: number;
  isBusy: boolean;
  error?: string;
  onSave: (content: string) => void;
  onCancel: () => void;
}

/** Takes the place of a message while the person changes it. */
export function EditMessage(props: EditMessageProps) {
  const { laterMessages, isBusy, error, onSave, onCancel } = props;
  const [draft, setDraft] = useState(props.content);
  const warningId = useId();
  const canSave = !isBusy && draft.trim() !== '';

  function submit(event: FormEvent) {
    event.preventDefault();
    if (canSave) onSave(draft.trim());
  }

  return (
    <form
      onSubmit={submit}
      onKeyDown={(event) => event.key === 'Escape' && onCancel()}
      className="glass w-full max-w-xl self-end rounded-3xl p-3"
    >
      <textarea
        autoFocus
        aria-label="Edit message"
        aria-describedby={warningId}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onFocus={({ target }) => target.setSelectionRange(draft.length, draft.length)}
        maxLength={8000}
        rows={2}
        className="field field-sizing-content block max-h-64 resize-none leading-relaxed"
      />
      <div id={warningId}>
        {laterMessages > 0 && (
          <p className="mt-2 text-sm text-warn">
            {laterMessages === 1
              ? 'The message after this one will be removed.'
              : `The ${laterMessages} messages after this one will be removed.`}
          </p>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-bad">
          {error}
        </p>
      )}
      <div className="mt-3 flex justify-end gap-2">
        <Button onClick={onCancel}>Cancel</Button>
        <Button type="submit" kind="primary" disabled={!canSave}>
          Replace and send
        </Button>
      </div>
    </form>
  );
}
