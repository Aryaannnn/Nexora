import type { Message } from '@assistant/contracts';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Button, LINK } from '../../components/controls';
import { Dialog } from '../../components/Dialog';
import { ApiRequestError, messageFor } from '../../shared/http';
import { ChatHeader } from './ChatHeader';
import { DocumentPicker, useDocumentChoice } from './DocumentPicker';
import { prepareToRead, readNewAnswer } from '../speech/use-listen';
import { MessageBox } from './MessageBox';
import { MessageList } from './MessageList';
import { newMessage } from './new-message';
import {
  useChat,
  useLastSending,
  useLiveAnswer,
  useSendMessage,
  useStopAnswer,
  type Sending,
} from './use-chat';

interface ChatPageProps {
  /** The public demo offers questions in some of its answers. */
  suggestFor?: (answer: Message) => string[];
  canSpeak?: boolean;
}

/** One saved chat. New chats begin on the home page. */
export function ChatPage({ suggestFor, canSpeak }: ChatPageProps) {
  const { chatId = '' } = useParams();
  // The key gives each chat a fresh start, so a draft never moves along.
  return (
    <section key={chatId} className="flex h-full flex-col">
      <OpenChat chatId={chatId} suggestFor={suggestFor} canSpeak={canSpeak} />
    </section>
  );
}

function OpenChat(props: ChatPageProps & { chatId: string }) {
  const { chatId, suggestFor, canSpeak } = props;
  const [text, setText] = useState('');
  const chat = useChat(chatId);
  const send = useSendMessage();
  const last = useLastSending(chatId);
  const live = useLiveAnswer(chatId);
  const stop = useStopAnswer(chatId);
  const [editing, setEditing] = useState<{ id: string; openedAt: number }>();
  const [jump, setJump] = useState(0);
  const [replacing, setReplacing] = useState<Message>();

  // The next question looks where the last one did.
  const { choice, setChoice } = useDocumentChoice(
    chat.data?.messages.findLast(({ role }) => role === 'user')?.documents,
  );

  const isPending = last?.status === 'pending';
  const sending = last?.sending;

  const jumpDown = () => setJump((count) => count + 1);

  // A new answer that arrived while this page was open, and that nobody stopped.
  const newAnswer = chat.data?.messages.at(-1);
  const wasPending = useRef(isPending);
  useEffect(() => {
    const isNew = wasPending.current && last?.status === 'success';
    wasPending.current = isPending;
    if (!isNew || canSpeak === false || newAnswer?.role !== 'assistant') return;
    if (newAnswer.isStopped) return;
    readNewAnswer({ chatId, messageId: newAnswer.id });
  }, [isPending, last?.status, newAnswer, canSpeak, chatId]);

  function ask(next: Sending) {
    prepareToRead();
    stop.reset();
    send.mutate(next);
    if (next.action !== 'edit') jumpDown();
  }

  function saveEdit(id: string, content: string) {
    // The form stays open until the server has the new text, so a failure before that
    // cannot lose it.
    const onAccepted = () => {
      setEditing(undefined);
      jumpDown();
    };
    ask({ action: 'edit', chatId, message: { id, content }, onAccepted });
  }

  function regenerate(answer: Message) {
    // Never throw away what the person wrote on a card without asking.
    const isEdited = answer.tools.some(
      ({ email, plan }) => (email?.version ?? plan?.version ?? 1) > 1,
    );
    if (isEdited) setReplacing(answer);
    else ask({ action: 'regenerate', chatId, answer });
  }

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

  const { conversation } = chat.data;
  const isWaiting = isPending || conversation.isAnswering;

  // The page hides an old answer while a new one takes its place. If that fails, the
  // old one is still in `chat.data` and comes back.
  const replaced = sending?.action === 'regenerate' ? sending.answer : undefined;
  const messages =
    isPending && replaced ? without(replaced, chat.data.messages) : chat.data.messages;
  const newest = messages.at(-1);

  // Show a message at once, before the server has confirmed that it is saved.
  const sent = sending?.action === 'send' ? sending.message : undefined;
  const unsaved = sent && !messages.some(({ id }) => id === sent.id) ? sent : undefined;

  // A question at the end of the chat, with nobody working on it, needs another try.
  const question = unsaved ?? (newest?.role === 'user' ? newest : undefined);
  const isEditOnItsWay = isPending && sending?.action === 'edit' && !live?.hasStarted;

  // Only a failure of this attempt, not one from before the form was opened.
  const editError =
    editing &&
    last?.error &&
    sending?.action === 'edit' &&
    sending.message.id === editing.id &&
    last.submittedAt >= editing.openedAt
      ? messageFor(last.error)
      : undefined;

  function progress() {
    if (!isWaiting || isEditOnItsWay) return undefined;
    if (isPending) {
      // Once the saved answer has been loaded, it takes the place of the live one.
      if (!question && !replaced) return undefined;
      const { text = '', tools = [], sources = [] } = live ?? {};
      // While a tool runs, its card already says what is going on.
      const isUsingTool = tools.some(({ status }) => status === 'running');
      return {
        text,
        tools,
        sources,
        note: text || isUsingTool ? undefined : 'Thinking…',
      };
    }
    const note = question
      ? 'Nexora is still writing. The answer appears when it is ready.'
      : 'Nexora is writing a new answer. It will replace the one above.';
    return { text: '', tools: [], sources: [], note };
  }

  function failure() {
    if (isWaiting) return undefined;
    if (question) {
      if (question.id === editing?.id) return undefined; // The form shows what is wrong.
      const { id, content, documents } = question;
      const message = { id, content, ...(documents && { documents }) };
      const isAboutThis =
        sending && sending.action !== 'regenerate' && sending.message.id === id;
      return {
        reason:
          last?.error && isAboutThis
            ? messageFor(last.error)
            : 'This message has no answer yet.',
        // The same ID as before, so the server does not save the message twice.
        retry: () => ask({ action: 'send', chatId, message }),
      };
    }
    // The date tells whether the old answer is still there: after a broken connection
    // the new one may have been saved all the same.
    const isStillOld =
      replaced && newest?.id === replaced.id && newest.createdAt === replaced.createdAt;
    if (!last?.error || !isStillOld || wasStoppedEarly(last.error)) return undefined;
    return {
      reason: `${messageFor(last.error)} Your old answer is still here.`,
      retry: () => ask({ action: 'regenerate', chatId, answer: newest }),
    };
  }

  return (
    <>
      <ChatHeader conversation={conversation} canSpeak={canSpeak} />
      {replacing && (
        <Dialog title="Replace your edited card?" onClose={() => setReplacing(undefined)}>
          <p className="text-soft">
            A new answer replaces this one, together with the changes that you made on the
            card. Tasks that you added stay.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button onClick={() => setReplacing(undefined)}>Keep it</Button>
            <Button
              kind="danger"
              disabled={isWaiting}
              onClick={() => {
                setReplacing(undefined);
                ask({ action: 'regenerate', chatId, answer: replacing });
              }}
            >
              Write a new one
            </Button>
          </div>
        </Dialog>
      )}
      <MessageList
        chatId={chatId}
        messages={messages}
        unsaved={unsaved}
        jump={jump}
        progress={progress()}
        failure={failure()}
        editing={editing && { id: editing.id, isBusy: isWaiting, error: editError }}
        onEdit={(id) => setEditing(id ? { id, openedAt: Date.now() } : undefined)}
        onSaveEdit={saveEdit}
        onRegenerate={regenerate}
        suggestFor={suggestFor}
        onSuggestion={(question) =>
          ask({ action: 'send', chatId, message: newMessage(question, 'auto') })
        }
        canSpeak={canSpeak}
        canChange={!isWaiting}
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
          onSend={(content) =>
            ask({ action: 'send', chatId, message: newMessage(content, choice) })
          }
          // Before the server has started, there is nothing to stop yet.
          onStop={live?.hasStarted || conversation.isAnswering ? stop.mutate : undefined}
          isStopping={stop.isPending}
          canSpeak={canSpeak}
          picker={<DocumentPicker choice={choice} onChoose={setChoice} />}
        />
      </div>
    </>
  );
}

const without = (answer: Message, messages: Message[]) =>
  messages.filter(({ id }) => id !== answer.id);

/** Someone who stops a new answer before its first word simply keeps the old one. */
const wasStoppedEarly = (error: Error) =>
  error instanceof ApiRequestError && error.code === 'STOPPED';
