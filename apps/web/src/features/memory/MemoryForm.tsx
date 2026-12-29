import type { Memory } from '@assistant/contracts';
import { useState, type FormEvent } from 'react';
import { Button, Choice } from '../../components/controls';
import { messageFor } from '../../shared/http';
import { MAX_LENGTH, TYPES } from './types';
import { useAddMemory, useChangeMemory } from './use-memories';

interface MemoryFormProps {
  /** Missing for a new memory. */
  memory?: Memory;
  onDone: () => void;
}

export function MemoryForm({ memory, onDone }: MemoryFormProps) {
  const [text, setText] = useState(memory?.text ?? '');
  const [type, setType] = useState(memory?.type ?? 'about-me');
  const add = useAddMemory();
  const change = useChangeMemory();
  const error = add.error ?? change.error;

  function submit(event: FormEvent) {
    event.preventDefault();
    const fields = { text: text.trim(), type };
    if (!memory) return add.mutate(fields, { onSuccess: onDone });
    // Without a difference, the page must not say that it was changed.
    if (fields.text === memory.text && type === memory.type) return onDone();
    change.mutate({ id: memory.id, ...fields }, { onSuccess: onDone });
  }

  return (
    <form className="space-y-5" onSubmit={submit}>
      <div>
        <label htmlFor="memory-text" className="mb-1.5 block font-medium">
          What should Nexora remember?
        </label>
        <textarea
          id="memory-text"
          autoFocus
          required
          rows={3}
          maxLength={MAX_LENGTH}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="I am preparing for AI engineer interviews"
          aria-describedby="memory-hint"
          className="field resize-none"
        />
        <p className="mt-1 text-right text-sm text-soft">
          {text.length} of {MAX_LENGTH}
        </p>
        <p id="memory-hint" className="mt-1 text-sm text-soft">
          No passwords, keys or card numbers, please. Nexora refuses what looks like one,
          but this check cannot catch everything.
        </p>
      </div>
      <Choice label="Type" options={TYPES} value={type} onChange={setType} />
      {error && (
        <p role="alert" className="text-sm text-bad">
          {messageFor(error)}
        </p>
      )}
      <Button
        type="submit"
        kind="primary"
        className="w-full"
        disabled={!text.trim() || add.isPending || change.isPending}
      >
        Save memory
      </Button>
    </form>
  );
}
