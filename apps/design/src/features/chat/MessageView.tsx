import { Check, Copy, Pencil, RotateCcw } from 'lucide-react';
import { motion } from 'motion/react';
import { useRef, useState, type ComponentProps } from 'react';
import Markdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import icon from '../../assets/icon.svg?inline';
import { Button, IconButton } from '../../components/controls';
import { editMessage, regenerate, toast, useApp } from '../../data/store';
import type { Message } from '../../data/types';
import { FileChip } from './Composer';

export function MessageView(props: {
  chatId: string;
  message: Message;
  isLast: boolean;
}) {
  return (
    <motion.li
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="group"
    >
      {props.message.role === 'user' ? <Question {...props} /> : <Answer {...props} />}
    </motion.li>
  );
}

function Question({ chatId, message }: { chatId: string; message: Message }) {
  const isAnswering = useApp((state) => state.isAnswering);
  const [draft, setDraft] = useState<string>();

  if (draft !== undefined) {
    return (
      <form
        className="glass ml-auto max-w-xl rounded-3xl p-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!draft.trim()) return;
          editMessage(chatId, message.id, draft.trim());
          setDraft(undefined);
        }}
      >
        <textarea
          autoFocus
          aria-label="Edit message"
          rows={3}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          className="field resize-none"
        />
        <p className="mt-2 text-sm text-soft">
          Messages after this one will be replaced.
        </p>
        <div className="mt-3 flex justify-end gap-2">
          <Button onClick={() => setDraft(undefined)}>Cancel</Button>
          <Button type="submit" kind="primary" disabled={!draft.trim()}>
            Send again
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="flex flex-col items-end gap-1.5">
      {message.attachments && message.attachments.length > 0 && (
        <div className="flex flex-wrap justify-end gap-2">
          {message.attachments.map((file) => (
            <FileChip key={file.id} file={file} />
          ))}
        </div>
      )}
      <p className="max-w-[86%] rounded-3xl rounded-br-lg border border-[#7fa8ff]/25 bg-linear-to-br from-[#2a4fb4]/75 to-[#3b3a9c]/70 px-5 py-3 leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">
        {message.content}
      </p>
      <div className="flex opacity-100 transition-opacity focus-within:opacity-100 md:opacity-0 md:group-hover:opacity-100">
        <IconButton
          icon={Pencil}
          size="small"
          label="Edit message"
          disabled={isAnswering}
          onClick={() => setDraft(message.content)}
        />
        <CopyButton text={message.content} label="Copy message" />
      </div>
    </div>
  );
}

function Answer(props: { chatId: string; message: Message; isLast: boolean }) {
  const { content, status } = props.message;
  const isBusy = status === 'thinking' || status === 'writing';

  return (
    <div className="flex gap-4">
      <img src={icon} alt="Nexora" className="mt-0.5 hidden size-8 sm:block" />
      <div className="min-w-0 flex-1">
        {status === 'thinking' ? (
          <p className="flex h-9 items-center gap-3 text-soft" role="status">
            Thinking
            <span className="thinking flex gap-1.5" aria-hidden="true">
              <i className="size-1.5 rounded-full bg-electric" />
              <i className="size-1.5 rounded-full bg-cyan" />
              <i className="size-1.5 rounded-full bg-violet" />
            </span>
          </p>
        ) : (
          <div className="prose pt-1">
            <Markdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeHighlight]}
              components={{ pre: CodeBlock }}
            >
              {content}
            </Markdown>
          </div>
        )}
        {status === 'stopped' && (
          <p className="mt-3 text-sm text-warn">You stopped this answer.</p>
        )}
        {!isBusy && (
          <div className="mt-2 -ml-2 flex">
            <CopyButton text={content} label="Copy answer" />
            {props.isLast && (
              <IconButton
                icon={RotateCcw}
                size="small"
                label="Write this answer again"
                onClick={() => regenerate(props.chatId)}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function CodeBlock({ children }: ComponentProps<'pre'>) {
  const ref = useRef<HTMLPreElement>(null);
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-[rgb(4_7_16/0.8)]">
      <div className="flex items-center justify-between border-b border-line py-1 pr-1.5 pl-4 text-sm text-soft">
        Code
        <CopyButton text={() => ref.current?.textContent ?? ''} label="Copy code" />
      </div>
      <pre ref={ref} className="overflow-x-auto p-4 text-[0.88rem] leading-relaxed">
        {children}
      </pre>
    </div>
  );
}

function CopyButton(props: { text: string | (() => string); label: string }) {
  const [isCopied, setIsCopied] = useState(false);
  async function copy() {
    try {
      const { text } = props;
      await navigator.clipboard.writeText(typeof text === 'string' ? text : text());
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 1600);
    } catch {
      toast('The browser did not allow copying. Select the text instead.');
    }
  }
  return (
    <IconButton
      icon={isCopied ? Check : Copy}
      size="small"
      label={isCopied ? 'Copied' : props.label}
      onClick={() => void copy()}
      className={isCopied ? 'text-good!' : ''}
    />
  );
}
