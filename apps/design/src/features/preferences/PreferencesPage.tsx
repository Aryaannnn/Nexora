import { Volume2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Avatar } from '../../app/Sidebar';
import { Button, Choice, Page, Switch } from '../../components/controls';
import { go, setPreferences, stop, toast, useApp } from '../../data/store';
import { listVoices, speak } from '../../services/voice';
import { MODELS } from '../chat/Composer';

const LOOKS = { Midnight: 'midnight', Carbon: 'carbon' } as const;
const LENGTHS = ['Short', 'Balanced', 'Detailed'] as const;

export function PreferencesPage() {
  const settings = useApp((state) => state.preferences);
  const toolsOn = useApp((state) => state.tools.filter(({ enabled }) => enabled).length);

  function deleteEverything(what: 'chats' | 'memories') {
    if (what === 'chats') stop();
    const before = useApp.getState();
    const kept = {
      chats: before.chats,
      memories: before.memories,
      chatId: before.chatId,
    };
    useApp.setState(what === 'chats' ? { chats: [], chatId: null } : { memories: [] });
    toast(what === 'chats' ? 'All chats deleted' : 'All memories deleted', () =>
      useApp.setState(kept),
    );
  }

  return (
    <Page title="Settings" intro="Changes apply at once.">
      <div className="max-w-3xl divide-y divide-line">
        <Group title="Profile">
          <div className="flex items-center gap-4 py-3">
            <Avatar name={settings.name} />
            <label className="flex-1">
              <span className="sr-only">Name</span>
              <input
                value={settings.name}
                maxLength={40}
                onChange={(event) => setPreferences({ name: event.target.value })}
                className="field"
              />
            </label>
          </div>
        </Group>

        <Group title="Look">
          <Row label="Theme">
            <Choice
              label="Theme"
              options={Object.keys(LOOKS) as (keyof typeof LOOKS)[]}
              value={settings.look === 'midnight' ? 'Midnight' : 'Carbon'}
              onChange={(name) => setPreferences({ look: LOOKS[name] })}
            />
          </Row>
          <Row label="Background light">
            <Slider
              label="Background light"
              min={0}
              max={1}
              step={0.1}
              value={settings.glow}
              text={`${Math.round(settings.glow * 100)}%`}
              onChange={(glow) => setPreferences({ glow })}
            />
          </Row>
          <Row label="Less movement" hint="Stops the orb, particles and transitions.">
            <Switch
              label="Less movement"
              isOn={settings.still}
              onChange={(still) => setPreferences({ still })}
            />
          </Row>
        </Group>

        <Group title="Voice">
          <VoiceSettings />
        </Group>

        <Group title="AI">
          <Row label="Model" hint="Larger models think better and answer slower.">
            <select
              aria-label="Model"
              value={settings.model}
              onChange={(event) => setPreferences({ model: event.target.value })}
              className="field w-auto!"
            >
              {MODELS.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </Row>
          <Row label="Answer length">
            <Choice
              label="Answer length"
              options={LENGTHS}
              value={settings.answerLength}
              onChange={(answerLength) => setPreferences({ answerLength })}
            />
          </Row>
        </Group>

        <Group title="Memory and privacy">
          <Row
            label="Remember new things"
            hint="When this is off, Nexora saves nothing new about you."
          >
            <Switch
              label="Remember new things"
              isOn={settings.memoryOn}
              onChange={(memoryOn) => setPreferences({ memoryOn })}
            />
          </Row>
          <Row
            label="Where your data is"
            hint="Chats, files and memories stay on this computer. Only web search and weather use the internet."
          />
          <Row label="Delete data">
            <div className="flex flex-wrap gap-2">
              <Button kind="danger" onClick={() => deleteEverything('memories')}>
                Delete all memories
              </Button>
              <Button kind="danger" onClick={() => deleteEverything('chats')}>
                Delete all chats
              </Button>
            </div>
          </Row>
        </Group>

        <Group title="Connections">
          <Row label="Tools" hint={`${toolsOn} tools are on.`}>
            <Button onClick={() => go('tools')}>Manage tools</Button>
          </Row>
        </Group>
      </div>
    </Page>
  );
}

function VoiceSettings() {
  const { voiceName, voiceSpeed } = useApp((state) => state.preferences);
  const [voices, setVoices] = useState(listVoices);
  const [isPlaying, setIsPlaying] = useState(false);
  const stopSpeaking = useRef<() => void>(undefined);

  useEffect(() => {
    if (typeof speechSynthesis === 'undefined') return;
    // Browsers load their voices late and say so with this event.
    const update = () => setVoices(listVoices());
    speechSynthesis.addEventListener?.('voiceschanged', update);
    return () => speechSynthesis.removeEventListener?.('voiceschanged', update);
  }, []);
  useEffect(() => () => stopSpeaking.current?.(), []);

  function play() {
    stopSpeaking.current?.();
    setIsPlaying(true);
    stopSpeaking.current = speak({
      text: 'Hello, I am Nexora. This is how I sound.',
      voiceName,
      speed: voiceSpeed,
      onProgress: () => {},
      onEnd: () => setIsPlaying(false),
    });
  }

  return (
    <>
      <Row
        label="Voice"
        hint={
          voices.length > 0
            ? 'These voices are part of this computer.'
            : 'This browser offers no voice of its own. Piper will add some.'
        }
      >
        {voices.length > 0 && (
          <select
            aria-label="Voice"
            value={voiceName}
            onChange={(event) => setPreferences({ voiceName: event.target.value })}
            className="field w-auto! max-w-56"
          >
            <option value="">Automatic</option>
            {voices.map(({ name, lang }) => (
              <option key={name} value={name}>
                {name} ({lang})
              </option>
            ))}
          </select>
        )}
      </Row>
      <Row label="Speed">
        <Slider
          label="Speed"
          min={0.6}
          max={1.6}
          step={0.1}
          value={voiceSpeed}
          text={`${voiceSpeed.toFixed(1)}×`}
          onChange={(speed) => setPreferences({ voiceSpeed: speed })}
        />
      </Row>
      {voices.length > 0 && (
        <Row label="Try it">
          <Button icon={Volume2} onClick={play} disabled={isPlaying}>
            {isPlaying ? 'Speaking' : 'Hear the voice'}
          </Button>
        </Row>
      )}
    </>
  );
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="grid gap-x-8 py-6 first:pt-0 md:grid-cols-[10rem_minmax(0,1fr)]">
    <h2 className="pt-3 text-lg font-semibold">{title}</h2>
    <div>{children}</div>
  </section>
);

function Row(props: { label: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-2 py-2.5">
      <div className="max-w-sm">
        <p>{props.label}</p>
        {props.hint && <p className="text-sm text-soft">{props.hint}</p>}
      </div>
      {props.children}
    </div>
  );
}

function Slider(props: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  text: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex items-center gap-3">
      <input
        type="range"
        aria-label={props.label}
        aria-valuetext={props.text}
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(event) => props.onChange(Number(event.target.value))}
        className="h-10 w-44 accent-electric"
      />
      <span className="w-12 text-right text-soft tabular-nums">{props.text}</span>
    </div>
  );
}
