import {
  ArrowUp,
  AudioLines,
  ChevronDown,
  FileText,
  Mic,
  Paperclip,
  Square,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { IconButton } from '../../components/controls';
import { go, send, setPreferences, stop, toast, useApp } from '../../data/store';
import type { Attachment } from '../../data/types';

export const MODELS = ['qwen3.5:2b', 'qwen3.5:4b', 'qwen3.5:9b'];

/** Where every message starts. Used on the home screen and in chats. */
export function Composer({ autoFocus = false }: { autoFocus?: boolean }) {
  const isAnswering = useApp((state) => state.isAnswering);
  const model = useApp((state) => state.preferences.model);
  const [text, setText] = useState('');
  const [files, setFiles] = useState<Attachment[]>([]);
  const [isDictating, setIsDictating] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Grow with the text, up to the limit set in the class below.
  useEffect(() => {
    const area = textRef.current;
    if (!area) return;
    area.style.height = 'auto';
    area.style.height = `${area.scrollHeight}px`;
  }, [text]);

  useEffect(() => {
    if (!isDictating) return;
    const timer = setTimeout(() => {
      setText('Explain how artificial intelligence works');
      setIsDictating(false);
      toast('Sample text. Whisper will write what you say.');
      textRef.current?.focus();
    }, 1800);
    return () => clearTimeout(timer);
  }, [isDictating]);

  function submit() {
    const content = text.trim();
    if (isAnswering || (!content && files.length === 0)) return;
    send(content || 'What is in this file?', files);
    setText('');
    setFiles([]);
  }

  function attach(list: FileList | null) {
    const added = [...(list ?? [])].map((file) => ({
      id: crypto.randomUUID(),
      name: file.name,
      previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined,
    }));
    setFiles((current) => [...current, ...added]);
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        attach(event.dataTransfer.files);
      }}
      className="glass-float w-full rounded-[1.6rem] p-2.5 text-left transition-[border-color,box-shadow] focus-within:border-electric/70 focus-within:shadow-[0_0_0_4px_rgb(91_149_255/0.14),0_24px_60px_-24px_rgb(0_0_0/0.8)]"
    >
      <AnimatePresence initial={false}>
        {files.length > 0 && (
          <motion.ul
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="flex flex-wrap gap-2 overflow-hidden px-1.5 pt-1 pb-2"
          >
            {files.map((file) => (
              <li key={file.id}>
                <FileChip
                  file={file}
                  onRemove={() => setFiles(files.filter(({ id }) => id !== file.id))}
                />
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>

      <textarea
        ref={textRef}
        rows={1}
        value={text}
        autoFocus={autoFocus}
        aria-label="Message"
        placeholder={isDictating ? 'Listening…' : 'Ask Nexora anything'}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          // While typing Japanese or Hindi, Enter may only confirm a suggestion.
          if (
            event.key === 'Enter' &&
            !event.shiftKey &&
            !event.nativeEvent.isComposing
          ) {
            event.preventDefault();
            submit();
          }
        }}
        className="block max-h-44 w-full resize-none bg-transparent px-3 py-2 text-[1.05rem] leading-relaxed outline-none placeholder:text-soft"
      />

      <div className="mt-1 flex items-center gap-1">
        <input
          ref={fileRef}
          type="file"
          multiple
          accept="image/*,.pdf,.docx,.txt"
          className="hidden"
          onChange={(event) => {
            attach(event.target.files);
            event.target.value = ''; // So that the same file can be chosen again.
          }}
        />
        <IconButton
          icon={Paperclip}
          label="Attach files"
          onClick={() => fileRef.current?.click()}
        />
        <label className="relative flex h-10 min-w-0 items-center rounded-lg text-sm text-soft transition-colors hover:bg-white/7 hover:text-ink">
          <span className="sr-only">Model</span>
          <select
            value={model}
            onChange={(event) => setPreferences({ model: event.target.value })}
            className="h-full min-w-0 appearance-none truncate rounded-lg bg-transparent pr-8 pl-3 [&>option]:bg-charcoal"
          >
            {MODELS.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 size-4" />
        </label>
        <span className="flex-1" />
        <IconButton
          icon={Mic}
          label={isDictating ? 'Stop dictation' : 'Dictate'}
          onClick={() => setIsDictating(!isDictating)}
          className={isDictating ? 'bg-cyan/15! text-cyan!' : ''}
        />
        <IconButton icon={AudioLines} label="Voice mode" onClick={() => go('voice')} />
        {isAnswering ? (
          <button
            type="button"
            onClick={stop}
            aria-label="Stop"
            title="Stop"
            className="ml-1 flex size-10 items-center justify-center rounded-full bg-white text-void"
          >
            <Square className="size-3.5 fill-current" />
          </button>
        ) : (
          <button
            type="submit"
            aria-label="Send"
            title="Send"
            disabled={!text.trim() && files.length === 0}
            className="ml-1 flex size-10 items-center justify-center rounded-full bg-linear-to-br from-[#4f8dff] to-[#6a62f2] text-white shadow-[0_0_24px_-4px_#4f8dff] transition-[filter,opacity] hover:brightness-112 disabled:bg-none disabled:text-soft disabled:shadow-none"
          >
            <ArrowUp className="size-5" />
          </button>
        )}
      </div>
    </form>
  );
}

export function FileChip(props: { file: Attachment; onRemove?: () => void }) {
  const { name, previewUrl } = props.file;
  return (
    <span className="glass flex max-w-60 items-center gap-2.5 rounded-xl p-1.5 pr-2.5 text-sm">
      {previewUrl ? (
        <img src={previewUrl} alt="" className="size-10 rounded-lg object-cover" />
      ) : (
        <span className="flex size-10 items-center justify-center rounded-lg bg-electric/15 text-electric">
          <FileText className="size-5" />
        </span>
      )}
      <span className="min-w-0 truncate">{name}</span>
      {props.onRemove && (
        <button
          type="button"
          onClick={props.onRemove}
          aria-label={`Remove ${name}`}
          className="text-soft hover:text-ink"
        >
          <X className="size-4" />
        </button>
      )}
    </span>
  );
}
