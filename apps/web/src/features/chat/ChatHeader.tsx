import type { Conversation } from '@assistant/contracts';
import { Pencil, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Button, IconButton } from '../../components/controls';
import { Dialog } from '../../components/Dialog';
import { messageFor } from '../../shared/http';
import { VoiceModeButton } from '../voice/VoiceModeButton';
import { useDeleteChat, useRenameChat } from './use-chat';

/** The bar above a chat: its title, and the buttons to rename and delete it. */
export function ChatHeader(props: { conversation: Conversation; canSpeak?: boolean }) {
  const { conversation, canSpeak = true } = props;
  const [mode, setMode] = useState<'show' | 'rename' | 'delete'>('show');
  const navigate = useNavigate();
  const rename = useRenameChat(conversation.id);
  const remove = useDeleteChat(conversation.id);
  const error = rename.error ?? remove.error;

  function close() {
    setMode('show');
    rename.reset();
    remove.reset();
  }

  function submitTitle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = String(new FormData(event.currentTarget).get('title'));
    rename.mutate(title, { onSuccess: close });
  }

  const problem = error && (
    <p role="alert" className="mt-2 text-sm text-bad">
      {messageFor(error)}
    </p>
  );

  return (
    <header className="flex min-h-18 shrink-0 items-center gap-1 border-b border-line px-4 sm:px-6">
      {mode === 'rename' ? (
        <form
          onSubmit={submitTitle}
          className="flex min-w-0 flex-1 flex-wrap items-center gap-2 py-3"
        >
          <input
            name="title"
            aria-label="Chat title"
            defaultValue={conversation.title}
            required
            maxLength={80}
            autoFocus
            className="field min-w-52 flex-1"
          />
          {problem}
          <Button type="submit" kind="primary" disabled={rename.isPending}>
            Save
          </Button>
          <Button onClick={close}>Cancel</Button>
        </form>
      ) : (
        <>
          <h1 className="min-w-0 flex-1 truncate font-semibold">{conversation.title}</h1>
          {canSpeak && <VoiceModeButton chatId={conversation.id} isSmall />}
          <IconButton
            icon={Pencil}
            label="Rename chat"
            onClick={() => setMode('rename')}
          />
          <IconButton
            icon={Trash2}
            label="Delete chat"
            onClick={() => setMode('delete')}
          />
        </>
      )}

      {mode === 'delete' && (
        <Dialog title="Delete this chat forever?" onClose={close}>
          <p className="break-words text-soft">
            “{conversation.title}” and all its messages will be gone. This cannot be
            undone.
          </p>
          {problem}
          <div className="mt-6 flex justify-end gap-2">
            <Button onClick={close}>Cancel</Button>
            <Button
              kind="danger"
              disabled={remove.isPending}
              onClick={() => remove.mutate(undefined, { onSuccess: () => navigate('/') })}
            >
              Delete
            </Button>
          </div>
        </Dialog>
      )}
    </header>
  );
}
