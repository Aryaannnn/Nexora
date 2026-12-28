import type { SendMessage } from '@assistant/contracts';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { messageFor } from '../../shared/http';
import { ChatHeader } from './ChatHeader';
import { ConversationList } from './ConversationList';
import { MessageBox } from './MessageBox';
import { MessageList } from './MessageList';
import {
  useChat,
  useCreateChat,
  useLastSending,
  useLiveAnswer,
  useSendMessage,
  useStopAnswer,
} from './use-chat';

/** The start page: a sidebar with all chats, and one open chat or a new one. */
export function ChatPage() {
  const { chatId } = useParams();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const openMenu = () => setIsMenuOpen(true);

  return (
    <div className="flex h-full">
      <ConversationList isOpen={isMenuOpen} onClose={() => setIsMenuOpen(false)} />
      {/* The key gives each chat a fresh start, so a draft never moves along. */}
      <section key={chatId ?? 'new'} className="flex min-w-0 flex-1 flex-col">
        {chatId ? (
          <OpenChat chatId={chatId} onOpenMenu={openMenu} />
        ) : (
          <NewChat onOpenMenu={openMenu} />
        )}
      </section>
    </div>
  );
}

const newMessage = (content: string): SendMessage => ({
  id: crypto.randomUUID(),
  content,
});

function NewChat({ onOpenMenu }: { onOpenMenu: () => void }) {
  const navigate = useNavigate();
  const create = useCreateChat();
  const send = useSendMessage();

  // The chat is created together with its first message, so no empty chats pile up.
  async function start(content: string) {
    const { id } = await create.mutateAsync();
    send.mutate({ chatId: id, message: newMessage(content) });
    await navigate(`/chats/${id}`);
  }

  return (
    <>
      <ChatHeader onOpenMenu={onOpenMenu} />
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-5 text-center">
        <h1 className="text-3xl font-semibold tracking-tight">How can I help?</h1>
        <p className="mt-3 max-w-md text-muted">
          I am Nexora. I run on this computer, so your messages stay here. An answer can
          take a few minutes.
        </p>
      </div>
      {create.error && (
        <p role="alert" className="px-5 pb-2 text-center text-bad">
          {messageFor(create.error)}
        </p>
      )}
      <MessageBox isBusy={create.isPending} onSend={start} />
    </>
  );
}

function OpenChat({ chatId, onOpenMenu }: { chatId: string; onOpenMenu: () => void }) {
  const chat = useChat(chatId);
  const send = useSendMessage();
  const last = useLastSending(chatId);
  const live = useLiveAnswer(chatId);
  const stop = useStopAnswer(chatId);

  // With an older copy at hand, a failed update is no reason to hide the chat.
  if (!chat.data) {
    return (
      <>
        <ChatHeader onOpenMenu={onOpenMenu} />
        {chat.error ? (
          <div role="alert" className="m-auto px-5 text-center">
            <p className="text-bad">{messageFor(chat.error)}</p>
            <button
              type="button"
              onClick={() => void chat.refetch()}
              className="mt-4 cursor-pointer font-medium text-accent hover:underline"
            >
              Try again
            </button>
            <span className="px-3 text-muted">or</span>
            <Link to="/" className="font-medium text-accent hover:underline">
              start a new chat
            </Link>
          </div>
        ) : (
          <p role="status" className="m-auto text-muted">
            Loading chat…
          </p>
        )}
      </>
    );
  }

  const { conversation, messages } = chat.data;
  const isWaiting = last?.status === 'pending' || conversation.isAnswering;

  // Show a message at once, before the server has confirmed that it is saved.
  const sent = last?.sending?.message;
  const unsaved = sent && !messages.some(({ id }) => id === sent.id) ? sent : undefined;

  // A question at the end of the chat, with nobody working on it, needs another try.
  const newest = messages.at(-1);
  const question = unsaved ?? (newest?.role === 'user' ? newest : undefined);
  const progress =
    last?.status === 'pending'
      ? { text: live?.text ?? '', note: live?.text ? undefined : 'Thinking…' }
      : {
          text: '',
          note: 'Nexora is still writing. The answer appears when it is ready.',
        };
  const failure =
    question && !isWaiting
      ? {
          reason:
            last?.error && sent?.id === question.id
              ? messageFor(last.error)
              : 'This message has no answer yet.',
          // The same ID as before, so the server does not save the message twice.
          retry: () => {
            const { id, content } = question;
            send.mutate({ chatId, message: { id, content } });
          },
        }
      : undefined;

  return (
    <>
      <ChatHeader conversation={conversation} onOpenMenu={onOpenMenu} />
      <MessageList
        messages={messages}
        unsaved={unsaved}
        lastSentId={sent?.id}
        // Once the saved answer has been loaded, it takes the place of the live one.
        progress={isWaiting && question ? progress : undefined}
        failure={failure}
      />
      {stop.error && isWaiting && (
        <p role="alert" className="px-5 pb-1 text-center text-sm text-bad">
          Not stopped. {messageFor(stop.error)}
        </p>
      )}
      <MessageBox
        isBusy={isWaiting}
        onSend={(content) => {
          stop.reset();
          send.mutate({ chatId, message: newMessage(content) });
        }}
        // Before the server has started, there is nothing to stop yet.
        onStop={live?.hasStarted || conversation.isAnswering ? stop.mutate : undefined}
        isStopping={stop.isPending}
      />
    </>
  );
}
