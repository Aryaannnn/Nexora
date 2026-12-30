import { Mic, MicOff } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Orb } from '../../components/Orb';
import { Particles } from '../../components/Particles';
import { VoiceWave } from '../../components/VoiceWave';
import { useReducedMotion } from '../../shared/use-reduced-motion';
import { useSession } from '../../shared/session-store';
import { LANGUAGES, type SpokenLanguage } from '../speech/use-speech';
import { voiceLevel } from '../speech/voice-level';
import { useScreenOn } from './use-screen-on';
import { useVoiceMode, type Step, type VoiceMode } from './use-voice-mode';
import { VoiceControls } from './VoiceControls';
import { VoiceWords } from './VoiceWords';

type Mood = NonNullable<Parameters<typeof Orb>[0]['mood']>;

/** What each step is called, how the orb moves, and what a tap on it does. */
const STEPS: Record<Step, { title: string; mood: Mood; tap?: string }> = {
  ready: { title: 'Tap the orb to start', mood: 'idle', tap: 'Start listening' },
  preparing: { title: 'Getting ready', mood: 'awake', tap: 'Speak now' },
  starting: { title: 'Opening the microphone', mood: 'idle' },
  listening: { title: 'Listening', mood: 'listening', tap: 'I have finished speaking' },
  writing: { title: 'Writing your words', mood: 'writing' },
  checking: { title: 'Is this right?', mood: 'awake', tap: 'Send now' },
  editing: { title: 'Change your words', mood: 'idle' },
  thinking: { title: 'Thinking', mood: 'thinking', tap: 'Interrupt and speak' },
  speaking: { title: 'Speaking', mood: 'speaking', tap: 'Interrupt and speak' },
  choosing: { title: 'Your choice', mood: 'idle', tap: 'Later, listen again' },
  paused: { title: 'Paused', mood: 'off', tap: 'Continue' },
  muted: { title: 'You are muted', mood: 'off', tap: 'Unmute and speak' },
};

/** A prepared conversation, for the public demo. It has no microphone. */
export interface VoiceExample {
  use: () => VoiceMode;
  hint: string;
}

/** The full screen for talking with Nexora: /voice, or /voice/<chat> for a saved chat. */
export function VoicePage({ example }: { example?: VoiceExample }) {
  // Somebody else who logs in from another tab gets a fresh start.
  const userId = useSession(({ session }) => session?.user.id);
  return example ? <Example {...example} /> : <Conversation key={userId} />;
}

function Example({ use: useExample, hint }: VoiceExample) {
  return <Screen voice={useExample()} exampleHint={hint} />;
}

function Conversation() {
  const { chatId } = useParams();
  const navigate = useNavigate();
  const voice = useVoiceMode(
    chatId,
    (id) => void navigate(`/voice/${id}`, { replace: true }),
  );
  return <Screen voice={voice} chatId={chatId} />;
}

function Screen(props: {
  voice: VoiceMode;
  chatId?: string | undefined;
  exampleHint?: string;
}) {
  const { voice, chatId, exampleHint } = props;
  const isExample = exampleHint !== undefined;
  const navigate = useNavigate();
  useScreenOn();
  const isStill = useReducedMotion();

  const { step, speech, language, setLanguage } = voice;
  const isWaitingForVoice = step === 'speaking' && speech === 'loading';
  const isHeld = step === 'speaking' && speech === 'paused'; // By a phone call.
  const { title, mood, ...looks } =
    STEPS[isWaitingForVoice ? 'thinking' : isHeld ? 'paused' : step];
  const exampleTap = step === 'ready' ? 'Play the example' : undefined;
  const tap = isExample ? exampleTap : looks.tap;
  // The buttons of a card must be in view, also on a phone.
  const needsRoom = step === 'choosing' || step === 'editing';
  const isMicrophoneOn = step === 'listening' && !isExample;
  const hasSound = step === 'listening' || (step === 'speaking' && speech === 'speaking');

  const close = () => void navigate(chatId ? `/chats/${chatId}` : '/', { replace: true });

  // The newest functions, without listening to the keyboard anew each time.
  const actions = useRef({ tap: voice.tap, toggleMute: voice.toggleMute, close });
  useLayoutEffect(() => {
    actions.current = { tap: voice.tap, toggleMute: voice.toggleMute, close };
  });
  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    page.current?.focus();
    function press(event: KeyboardEvent) {
      if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
      const target = event.target instanceof Element ? event.target : undefined;
      if (target?.closest('dialog')) return; // It has its own Escape.
      if (event.key === 'Escape') return actions.current.close();
      if (target?.closest('input,textarea,select')) return;
      if (event.key.toLowerCase() === 'm') actions.current.toggleMute();
      if (event.key === ' ' && !target?.closest('button,a,summary')) {
        event.preventDefault(); // It would scroll.
        actions.current.tap();
      }
    }
    addEventListener('keydown', press);
    return () => removeEventListener('keydown', press);
  }, []);

  return (
    <main
      ref={page}
      tabIndex={-1}
      aria-label="Voice mode"
      className="fixed inset-0 flex h-dvh flex-col items-center overflow-hidden bg-[radial-gradient(ellipse_at_50%_38%,#0c1a44,#060a1a_52%,#03050c)] outline-none"
    >
      <Particles />

      <header className="relative flex w-full items-center justify-between gap-3 p-4 sm:p-6">
        <p
          role="status"
          className={`flex min-h-9 items-center gap-2 rounded-full border px-3 text-sm ${isMicrophoneOn ? 'border-bad/50 bg-bad/15 text-ink' : 'border-line text-soft'}`}
        >
          {isMicrophoneOn ? (
            <>
              <span className="size-2.5 rounded-full bg-bad motion-safe:animate-pulse" />
              <Mic className="size-4" aria-hidden="true" />
              Microphone on
            </>
          ) : (
            <>
              <MicOff className="size-4" aria-hidden="true" />
              {isExample ? 'Example: no microphone' : 'Microphone off'}
            </>
          )}
        </p>
        {!isExample && (
          <select
            aria-label="Language that you speak"
            value={language}
            onChange={({ target }) => setLanguage(target.value as SpokenLanguage)}
            className="min-h-9 rounded-lg border border-line bg-side px-2 text-sm"
          >
            {Object.entries(LANGUAGES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        )}
      </header>

      <div className="relative flex min-h-0 w-full flex-1 flex-col items-center">
        <button
          type="button"
          onClick={voice.tap}
          disabled={!tap}
          aria-label={tap ?? title}
          title={tap}
          className={`-mt-4 aspect-square shrink-0 rounded-full outline-offset-[-1.5rem] motion-safe:transition-[width] ${needsRoom ? 'w-[min(40vw,20dvh)]' : 'w-[min(92vw,30rem,40dvh)]'}`}
        >
          {/* A still orb is drawn once, so it needs a new start to change its look. */}
          <Orb
            key={isStill ? mood : ''}
            mood={mood}
            voice={voiceLevel}
            className="w-full"
          />
        </button>

        <div
          className={`flex min-h-0 ${needsRoom ? '' : '-mt-6'} w-full max-w-2xl flex-1 flex-col items-center px-5`}
        >
          <h1
            aria-live="polite"
            className="text-center text-2xl font-semibold tracking-tight sm:text-3xl"
          >
            {title}
          </h1>
          <div
            className={`flex w-44 shrink-0 items-center justify-center ${needsRoom ? 'h-3' : 'h-9'}`}
          >
            {hasSound && (
              <VoiceWave mode="speaking" level={voiceLevel} className="h-8 w-full" />
            )}
          </div>
          <VoiceWords
            voice={voice}
            chatId={chatId}
            isWaitingForVoice={isWaitingForVoice}
            exampleHint={exampleHint}
          />
        </div>
      </div>

      <VoiceControls voice={voice} canMute={!isExample} onClose={close} />
    </main>
  );
}
