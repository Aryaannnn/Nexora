import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { LINK } from '../../components/controls';
import { messageFor } from '../../shared/http';
import { ChatHeader } from './ChatHeader';
import { MessageBox } from './MessageBox';
import { MessageList } from './MessageList';
import { newMessage } from './new-message';
import {
  useChat,
  useLastSending,
  useLiveAnswer,
  useSendMessage,
  useStopAnswer,
} from './use-chat';

/** One saved chat. New chats begin on the home page. */
export function ChatPage() {
  const { chatId = '' } = useParams();
  // The key gives each chat a fresh start, so a draft never moves along.
  return (
    <section key={chatId} className="flex h-full flex-col">
      <OpenChat chatId={chatId} />
    </section>
  );
}

function OpenChat({ chatId }: { chatId: string }) {
  const [text, setText] = useState('');
  const chat = useChat(chatId);
  const send = useSendMessage();
  const last = useLastSending(chatId);
  const live = useLiveAnswer(chatId);
  const stop = useStopAnswer(chatId);

  // With an older copy at hand, a failed update is no reason to hide the chat.
  if (!chat.data) {
    return (
      <>
        {chat.error ? (
          <div role="alert" className="m-auto px-5 text-center">
            <p className="text-bad">{messageFor(chat.error)}</p>
            <button
              type="button"
              onClick={() => void chat.refetch()}
              className={`mt-4 ${LINK}`}
            >
              Try again
            </button>
            <span className="px-3 text-soft">or</span>
            <Link to="/" className={LINK}>
              start a new chat
            </Link>
          </div>
        ) : (
          <p role="status" className="m-auto text-soft">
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
      <ChatHeader conversation={conversation} />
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
      <div className="mx-auto w-full max-w-3xl px-4 pt-2 pb-4 sm:pb-6">
        <MessageBox
          text={text}
          onTextChange={setText}
          isBusy={isWaiting}
          onSend={(content) => {
            stop.reset();
            send.mutate({ chatId, message: newMessage(content) });
          }}
          // Before the server has started, there is nothing to stop yet.
          onStop={live?.hasStarted || conversation.isAnswering ? stop.mutate : undefined}
          isStopping={stop.isPending}
        />
      </div>
    </>
  );
}
