import { CalendarCheck, Code, Lightbulb, Mail, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Orb } from '../../components/Orb';
import { Particles } from '../../components/Particles';
import { messageFor } from '../../shared/http';
import { DocumentPicker, useDocumentChoice } from '../chat/DocumentPicker';
import { MessageBox } from '../chat/MessageBox';
import { newMessage } from '../chat/new-message';
import { voiceLevel } from '../speech/voice-level';
import { STATES } from '../receipts/states';
import { useLatestReceipt } from '../receipts/use-latest-receipt';
import { useSession } from '../../shared/session-store';
import { useConversations, useCreateChat, useSendMessage } from '../chat/use-chat';
import { VoiceModeButton } from '../voice/VoiceModeButton';
import { describeDay, greeting } from './dates';

interface Prompt {
  icon: LucideIcon;
  label: string;
  start: string;
}

/** Each card writes the beginning of a message. The person finishes and sends it.
 * Short words, because the message also becomes the title of the chat. */
const PROMPTS: Prompt[] = [
  {
    icon: Lightbulb,
    label: 'Explain something',
    start: 'Explain in simple words: ',
  },
  { icon: Code, label: 'Write code', start: 'Write code for: ' },
  { icon: Mail, label: 'Draft an email', start: 'Draft an email about: ' },
  {
    icon: CalendarCheck,
    label: 'Make a study plan',
    start: 'Make a study plan for: ',
  },
];

const INTRO =
  'I run on this computer, and your messages stay here. Only when you ask for the ' +
  'weather, the name of the place goes to Open-Meteo. An answer can take a few minutes.';

interface HomePageProps {
  prompts?: Prompt[];
  intro?: string;
  canSpeak?: boolean;
  hasVoiceMode?: boolean;
}

/** The start page, where every new chat begins. The public demo has its own words. */
export function HomePage(props: HomePageProps) {
  const { prompts = PROMPTS, intro = INTRO, canSpeak = true } = props;
  const { hasVoiceMode = canSpeak } = props;
  const navigate = useNavigate();
  const create = useCreateChat();
  const send = useSendMessage();
  const [text, setText] = useState('');
  const { choice, setChoice } = useDocumentChoice();
  const [isWriting, setIsWriting] = useState(false);
  const boxRef = useRef<HTMLTextAreaElement>(null);

  const { receipt, state } = useLastState();

  // "New chat" also works for someone who is already on this page.
  const location = useLocation();
  useEffect(() => {
    if (location.state?.write) boxRef.current?.focus();
  }, [location]);

  // The chat is created together with its first message, so no empty chats pile up.
  async function start(content: string) {
    const { id } = await create.mutateAsync();
    send.mutate({ action: 'send', chatId: id, message: newMessage(content, choice) });
    await navigate(`/chats/${id}`);
  }

  /** Puts the card's words in front of the text. Another card's words make room. */
  function begin(words: string) {
    const other = prompts.find((prompt) => text.startsWith(prompt.start));
    setText(words + text.slice(other?.start.length ?? 0));
    boxRef.current?.focus();
  }

  return (
    <div className="relative h-full">
      <Particles />
      <div className="relative h-full overflow-y-auto">
        <div className="mx-auto flex min-h-full max-w-4xl flex-col items-center justify-center px-4 py-6 sm:px-8">
          <Orb
            tone={state && STATES[state].tone}
            mood={isWriting ? 'awake' : 'idle'}
            voice={voiceLevel}
            className="-mb-6 w-[min(19rem,68vw,38vh)]"
          />
          <h1 className="text-center text-[clamp(1.75rem,4.4vw,2.7rem)] leading-[1.12] font-semibold tracking-[-0.025em] text-balance">
            {greeting()} <br />
            How can I help you today?
          </h1>
          {state && <LastAnswer state={state} hasReceipt={Boolean(receipt)} />}
          <p className="mt-3 text-center text-balance text-soft">{intro}</p>
          {hasVoiceMode && <VoiceModeButton />}

          <div
            className="mt-7 w-full max-w-3xl"
            onFocus={() => setIsWriting(true)}
            onBlur={() => setIsWriting(false)}
          >
            {create.error && (
              <p role="alert" className="pb-2 text-center text-bad">
                {messageFor(create.error)}
              </p>
            )}
            <MessageBox
              ref={boxRef}
              text={text}
              onTextChange={setText}
              isBusy={create.isPending}
              onSend={start}
              canSpeak={canSpeak}
              picker={<DocumentPicker choice={choice} onChoose={setChoice} />}
            />
          </div>

          <ul
            className={`mt-4 grid w-full max-w-3xl grid-cols-2 gap-2.5 ${prompts.length > 4 ? 'md:grid-cols-3' : 'lg:grid-cols-4'}`}
          >
            {prompts.map(({ icon: Icon, label, start: words }) => (
              <li key={label}>
                <button
                  type="button"
                  onClick={() => begin(words)}
                  className="glass group flex size-full flex-col gap-3 rounded-2xl p-4 text-left text-[0.95rem] leading-snug transition-[border-color,box-shadow] hover:border-electric/60 hover:shadow-[0_0_34px_-12px_#4f8dff]"
                >
                  <Icon
                    className="size-5 text-electric transition-colors group-hover:text-cyan"
                    aria-hidden="true"
                  />
                  {label}
                </button>
              </li>
            ))}
          </ul>
          <RecentChats />
        </div>
      </div>
    </div>
  );
}

/** The orb has the colour of the newest answer. A new person has none yet. */
function useLastState() {
  const { data: receipt, error } = useLatestReceipt(
    useSession(({ session }) => session?.user.id),
  );
  const { data: chats } = useConversations();
  if (receipt) return { receipt, state: receipt.state };
  // The very first answer may still be on its way.
  const isOlder = receipt === null && chats?.some(({ isAnswering }) => !isAnswering);
  return { state: isOlder || error ? ('not-known' as const) : undefined };
}

/** Says in words what the orb shows as a colour. */
function LastAnswer(props: { state: keyof typeof STATES; hasReceipt: boolean }) {
  const { label, icon: Icon, text } = STATES[props.state];
  return (
    <p className="mt-3 flex items-center gap-2 text-sm">
      <Icon className={`size-4 ${text}`} aria-hidden="true" />
      Last answer: {props.hasReceipt ? label : 'no receipt'}
    </p>
  );
}

/** Nothing for a new person. When loading fails, the list of chats says so. */
function RecentChats() {
  const { data } = useConversations();
  if (!data?.length) return null;

  return (
    <section aria-label="Recent chats" className="mt-8 w-full max-w-3xl">
      <h2 className="font-semibold">Recent chats</h2>
      <ul className="mt-2 divide-y divide-line">
        {data.slice(0, 3).map(({ id, title, updatedAt }) => (
          <li key={id}>
            <Link
              to={`/chats/${id}`}
              className="flex min-h-12 items-center justify-between gap-4 text-soft transition-colors hover:text-ink"
            >
              <span className="truncate">{title}</span>
              <span className="shrink-0 text-sm">{describeDay(updatedAt)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
