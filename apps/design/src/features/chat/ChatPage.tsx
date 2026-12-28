import { ArrowDown, Pencil, Trash2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { IconButton } from '../../components/controls';
import { Orb } from '../../components/Orb';
import { deleteChat, renameChat, useApp } from '../../data/store';
import type { Chat } from '../../data/types';
import { Composer } from './Composer';
import { MessageView } from './MessageView';

export function ChatPage() {
  const chat = useApp(({ chats, chatId }) => chats.find(({ id }) => id === chatId));
  return chat ? <OpenChat key={chat.id} chat={chat} /> : <NewChat />;
}

function NewChat() {
  return (
    <div className="flex h-full flex-col items-center justify-center px-4 pb-10">
      <Orb className="w-52" />
      <h1 className="mb-7 text-center text-3xl font-semibold tracking-tight">
        What is on your mind?
      </h1>
      <div className="w-full max-w-3xl">
        <Composer autoFocus />
      </div>
    </div>
  );
}

function OpenChat({ chat }: { chat: Chat }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [isAtEnd, setIsAtEnd] = useState(true);
  const lastText = chat.messages.at(-1)?.content;

  // Follow the answer, unless the person has scrolled up to read something.
  useEffect(() => {
    const area = scrollRef.current;
    if (area && isAtEnd) area.scrollTop = area.scrollHeight;
  }, [chat.messages.length, lastText, isAtEnd]);

  return (
    <div className="flex h-full flex-col">
      <ChatTitle chat={chat} />
      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          onScroll={({ currentTarget: area }) =>
            setIsAtEnd(area.scrollHeight - area.scrollTop - area.clientHeight < 60)
          }
          className="h-full overflow-y-auto px-4 sm:px-6"
        >
          <ol className="mx-auto max-w-3xl space-y-7 py-7">
            {chat.messages.map((message, index) => (
              <MessageView
                key={message.id}
                chatId={chat.id}
                message={message}
                isLast={index === chat.messages.length - 1}
              />
            ))}
          </ol>
        </div>
        <AnimatePresence>
          {!isAtEnd && (
            <motion.button
              type="button"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              onClick={() => setIsAtEnd(true)}
              aria-label="Go to the newest message"
              className="glass-float absolute bottom-3 left-1/2 -ml-5 flex size-10 items-center justify-center rounded-full"
            >
              <ArrowDown className="size-5" />
            </motion.button>
          )}
        </AnimatePresence>
      </div>
      <div className="px-4 pb-4 sm:px-6 sm:pb-6">
        <div className="mx-auto max-w-3xl">
          <Composer />
        </div>
      </div>
    </div>
  );
}

function ChatTitle({ chat }: { chat: Chat }) {
  const [draft, setDraft] = useState<string>();

  function save() {
    if (draft?.trim()) renameChat(chat.id, draft.trim());
    setDraft(undefined);
  }

  return (
    <header className="flex h-18 shrink-0 items-center gap-1 border-b border-line px-4 sm:px-6">
      {draft === undefined ? (
        <h1 className="min-w-0 flex-1 truncate font-semibold">{chat.title}</h1>
      ) : (
        <form
          className="flex-1"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <input
            autoFocus
            aria-label="Chat title"
            value={draft}
            maxLength={80}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={save}
            onKeyDown={(event) => event.key === 'Escape' && setDraft(undefined)}
            className="field max-w-md"
          />
        </form>
      )}
      <IconButton
        icon={Pencil}
        label="Rename chat"
        onClick={() => setDraft(chat.title)}
      />
      <IconButton icon={Trash2} label="Delete chat" onClick={() => deleteChat(chat.id)} />
    </header>
  );
}
