import type { Conversation } from '@assistant/contracts';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { messageFor } from '../../shared/http';
import { useDeleteChat, useRenameChat } from './use-chat';

const BUTTON =
  'cursor-pointer rounded-lg px-3 py-2 text-sm text-muted transition-colors hover:bg-line/50 hover:text-ink disabled:opacity-60';

interface ChatHeaderProps {
  /** Missing for a new chat. */
  conversation?: Conversation;
  onOpenMenu: () => void;
}

/** The bar above a chat: its title, and on a phone the button that opens the sidebar. */
export function ChatHeader({ conversation, onOpenMenu }: ChatHeaderProps) {
  return (
    <div className="flex min-h-13 items-center gap-1 border-b border-line px-2 md:px-4">
      <button type="button" onClick={onOpenMenu} className={`${BUTTON} md:hidden`}>
        Chats
      </button>
      {conversation && <TitleBar conversation={conversation} />}
    </div>
  );
}

function TitleBar({ conversation }: { conversation: Conversation }) {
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
    <span role="alert" className="text-sm text-bad">
      {messageFor(error)}
    </span>
  );

  if (mode === 'rename') {
    return (
      <form onSubmit={submitTitle} className="flex min-w-0 flex-1 items-center gap-1">
        <input
          name="title"
          aria-label="Chat title"
          defaultValue={conversation.title}
          required
          maxLength={80}
          autoFocus
          className="min-w-0 flex-1 rounded-lg border border-line bg-panel px-3 py-1.5"
        />
        {problem}
        <button type="submit" disabled={rename.isPending} className={BUTTON}>
          Save
        </button>
        <button type="button" onClick={close} className={BUTTON}>
          Cancel
        </button>
      </form>
    );
  }

  if (mode === 'delete') {
    return (
      <div className="flex min-w-0 flex-1 items-center gap-1 pl-2">
        <p className="min-w-0 flex-1 text-sm">Delete this chat forever?</p>
        {problem}
        <button
          type="button"
          disabled={remove.isPending}
          onClick={() => remove.mutate(undefined, { onSuccess: () => navigate('/') })}
          className={`${BUTTON} font-medium text-bad`}
        >
          Delete
        </button>
        <button type="button" onClick={close} className={BUTTON}>
          Cancel
        </button>
      </div>
    );
  }

  return (
    <>
      <h1 className="min-w-0 flex-1 truncate px-2 font-medium">{conversation.title}</h1>
      <button type="button" onClick={() => setMode('rename')} className={BUTTON}>
        Rename
      </button>
      <button type="button" onClick={() => setMode('delete')} className={BUTTON}>
        Delete
      </button>
    </>
  );
}
