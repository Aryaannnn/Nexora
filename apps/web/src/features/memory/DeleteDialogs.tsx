import type { Memory } from '@assistant/contracts';
import { useState, type FormEvent } from 'react';
import { Button } from '../../components/controls';
import { Dialog } from '../../components/Dialog';
import { messageFor } from '../../shared/http';
import { useDeleteAllMemories, useDeleteMemory } from './use-memories';

export function DeleteDialog(props: { memory: Memory; onClose: () => void }) {
  const { memory, onClose } = props;
  const remove = useDeleteMemory();
  return (
    <Dialog title="Delete this memory?" onClose={onClose}>
      <p className="[overflow-wrap:anywhere] text-soft">
        “{memory.text}” will be gone, also from cards and links in old chats. The text of
        old messages stays. This cannot be undone.
      </p>
      <Problem error={remove.error} />
      <div className="mt-6 flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button
          kind="danger"
          disabled={remove.isPending}
          onClick={() => remove.mutate(memory.id, { onSuccess: onClose })}
        >
          Delete
        </Button>
      </div>
    </Dialog>
  );
}

const WORD = 'delete';

/** Asks for a typed word, because one wrong click must not remove everything. */
export function DeleteAllDialog(props: { count: number; onClose: () => void }) {
  const { count, onClose } = props;
  const [typed, setTyped] = useState('');
  const remove = useDeleteAllMemories();
  const isSure = typed.trim().toLowerCase() === WORD;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (isSure) remove.mutate(undefined, { onSuccess: onClose });
  }

  return (
    <Dialog title="Delete all memories?" onClose={onClose}>
      <form onSubmit={submit}>
        <p className="text-soft">
          {count === 1 ? 'Your only memory' : `All ${count} memories`} will be gone, also
          paused ones and those that your search hides, and also from cards and links in
          old chats. The text of old messages stays. This cannot be undone. If you want a
          copy, close this window and press Download first.
        </p>
        <label className="mt-5 block">
          <span className="mb-1.5 block font-medium">Type “{WORD}” to confirm</span>
          <input
            autoFocus
            autoComplete="off"
            autoCapitalize="none"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            className="field"
          />
        </label>
        <Problem error={remove.error} />
        <div className="mt-6 flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" kind="danger" disabled={!isSure || remove.isPending}>
            Delete all
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

const Problem = ({ error }: { error: Error | null }) =>
  error && (
    <p role="alert" className="mt-2 text-sm text-bad">
      {messageFor(error)}
    </p>
  );
