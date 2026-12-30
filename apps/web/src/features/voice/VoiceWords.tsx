import type { Message } from '@assistant/contracts';
import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../../components/controls';
import { messageFor } from '../../shared/http';
import { Markdown } from '../chat/Markdown';
import { Sources } from '../chat/Sources';
import { ToolCard } from '../chat/ToolCard';
import { useLiveAnswer } from '../chat/use-chat';
import { Receipt } from '../receipts/Receipt';
import { needsClick, type Step, type VoiceMode } from './use-voice-mode';

const SLOW_AFTER_MS = 15_000;

const HINTS: Partial<Record<Step, string>> = {
  ready: 'Your voice stays on this computer, and it is not saved.',
  preparing:
    'After a break, the chat model needs one to three minutes. You can also tap the orb and speak now, but then everything is slower.',
  starting: 'Your browser may ask for permission.',
  listening: 'Speak, then pause. In a loud place, tap the orb when you have finished.',
  checking: 'I send this in 2 seconds.',
  choosing: 'Only a click on the card saves something. Your voice cannot do that.',
  paused: 'The microphone is off. Tap the orb to continue.',
  muted: 'Nexora cannot hear you. Tap the orb to speak again.',
};

/** Under the orb: what the person said, the answer, and what there is to click. */
export function VoiceWords(props: {
  voice: VoiceMode;
  chatId: string | undefined;
  isWaitingForVoice: boolean;
  /** Takes the place of the hints. */
  exampleHint: string | undefined;
}) {
  const { voice, chatId, isWaitingForVoice, exampleHint } = props;
  const { step, words, note, answer, chatError } = voice;
  const live = useLiveAnswer(chatId ?? '');
  if (step === 'editing') return <EditWords voice={voice} />;

  const isThinking = step === 'thinking' && !answer;
  const hint =
    exampleHint ?? (isWaitingForVoice ? 'Getting the voice ready…' : HINTS[step]);
  return (
    <div className="flex min-h-0 w-full flex-1 flex-col items-center gap-3 overflow-y-auto pb-2">
      {chatError && <Note text={messageFor(chatError)} isProblem />}
      {note && <Note {...note} />}
      {voice.canTryAgain && <Button onClick={voice.tap}>Try again</Button>}
      {step === 'choosing' && <Button onClick={voice.later}>Later</Button>}
      {words && (
        <p className="max-w-xl text-center text-sm [overflow-wrap:anywhere] text-soft">
          <span className="sr-only">You said: </span>“{words}”
        </p>
      )}
      {step === 'checking' && (
        <div className="flex gap-2">
          <Button onClick={voice.edit}>Edit</Button>
          <Button onClick={voice.cancel}>Cancel</Button>
        </div>
      )}
      {answer && <Answer chatId={chatId} answer={answer} />}
      {isThinking && live && (
        <article aria-label="Nexora" className="w-full max-w-xl text-sm sm:text-base">
          <Cards tools={live.tools} />
          <Markdown text={live.text} sources={live.sources} hasLinks={false} />
        </article>
      )}
      {hint && (
        <p className="max-w-md text-center text-sm text-balance text-soft">{hint}</p>
      )}
      {isThinking && !live?.text && <SlowNote />}
    </div>
  );
}

/** The saved answer. The chat shows it too, with everything that can be done with it. */
function Answer({ chatId, answer }: { chatId: string | undefined; answer: Message }) {
  const { id, content, tools, sources, receipt } = answer;
  const place = chatId === undefined ? undefined : { chatId, messageId: id };
  const hasReadFiles = tools.some(({ search }) => search && search.places > 0);
  return (
    <article aria-label="Nexora" className="w-full max-w-xl text-sm sm:text-base">
      {/* What waits for a click comes first, so nobody has to look for it. */}
      {needsClick(answer) && <Cards tools={tools} place={place} />}
      <Markdown text={content} sources={sources} hasLinks={!hasReadFiles} />
      {!needsClick(answer) && <Cards tools={tools} place={place} />}
      {sources.length > 0 && <Sources sources={sources} />}
      {receipt && (
        <div className="mt-1 -ml-2">
          <Receipt receipt={receipt} />
        </div>
      )}
    </article>
  );
}

function Cards(props: {
  tools: Message['tools'];
  place?: { chatId: string; messageId: string } | undefined;
}) {
  const { tools, place } = props;
  if (tools.length === 0) return null;
  return (
    <div className="my-2 flex flex-col gap-2">
      {tools.map((tool) => (
        <ToolCard
          key={tool.id}
          tool={tool}
          place={place && { ...place, toolId: tool.id }}
        />
      ))}
    </div>
  );
}

function Note({ text, isProblem }: { text: string; isProblem: boolean }) {
  return (
    <p
      role={isProblem ? 'alert' : 'status'}
      className={`max-w-md text-center text-sm ${isProblem ? 'text-bad' : 'text-warn'}`}
    >
      {text}
    </p>
  );
}

/** The very first answer waits until the chat model is loaded and has read its rules. */
function SlowNote() {
  const [isSlow, setIsSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!isSlow) return null;
  return (
    <p role="status" className="max-w-md text-center text-sm text-soft">
      The first answer can take a minute or two, because the chat model gets ready. The
      next ones are faster.
    </p>
  );
}

function EditWords({ voice }: { voice: VoiceMode }) {
  const [text, setText] = useState(voice.words);
  function submit(event: FormEvent) {
    event.preventDefault();
    voice.ask(text);
  }
  return (
    <form onSubmit={submit} className="flex w-full max-w-xl flex-col gap-3">
      <textarea
        aria-label="Your words"
        value={text}
        onChange={({ target }) => setText(target.value)}
        rows={3}
        maxLength={8000}
        autoFocus
        className="field resize-none"
      />
      <div className="flex justify-center gap-2">
        <Button type="submit" kind="primary" disabled={!text.trim()}>
          Send
        </Button>
        <Button onClick={voice.cancel}>Cancel</Button>
      </div>
    </form>
  );
}
