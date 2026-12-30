import type { ListenEvent } from '@assistant/contracts';
import { create } from 'zustand';
import { apiStream } from '../../shared/api-client';
import { ApiRequestError, messageFor } from '../../shared/http';
import { useSession } from '../../shared/session-store';
import { openPlayer, wakeSpeaker, type Player } from './player';
import { useReadAloud } from './read-aloud-setting';
import { setVoiceLevel, setVoiceSource } from './voice-level';

export interface AnswerPlace {
  chatId: string;
  messageId: string;
}

interface ListenState {
  step:
    | 'idle'
    | 'loading' // Nothing to hear yet, or the next sentence is not ready.
    | 'speaking'
    | 'paused';
  /** The answer that is read, or was read last. */
  messageId?: string;
  /** What the person should know about it. */
  note?: { text: string; isProblem: boolean };
  /** Nexora is quiet for as long as the person speaks. */
  isMicrophoneOn: boolean;
}

/** There is only one voice, so there is only one of these for the whole page. */
export const useListen = create<ListenState>()(() => ({
  step: 'idle',
  isMicrophoneOn: false,
}));

let player: Player | undefined;
let request: AbortController | undefined;

/** Ends everything at once, also the work on the server. */
export function stopListening(): void {
  request?.abort();
  request = undefined;
  if (player) setVoiceLevel(0);
  player?.stop();
  player = undefined;
  if (useListen.getState().step !== 'idle') useListen.setState({ step: 'idle' });
}

export async function startListening(
  { chatId, messageId }: AnswerPlace,
  isAutomatic = false,
): Promise<void> {
  if (useListen.getState().isMicrophoneOn) return;
  stopListening();
  const mine = new AbortController();
  request = mine;
  const isMine = () => request === mine;
  const end = (text?: string, isProblem = true) => {
    if (!isMine()) return;
    stopListening();
    useListen.setState({ note: text ? { text, isProblem } : undefined });
  };
  useListen.setState({ step: 'loading', messageId, note: undefined });

  try {
    let isCut = false;
    const opened = await openPlayer({
      onSound: (isSpeaking) => {
        if (!isMine() || useListen.getState().step === 'paused') return;
        useListen.setState({ step: isSpeaking ? 'speaking' : 'loading' });
      },
      onEnd: () =>
        end(isCut ? 'This answer is long, so I read only the first part.' : '', false),
      onInterrupt: () => {
        if (isMine()) useListen.setState({ step: 'paused' });
      },
    });
    if (!isMine()) return opened?.stop();
    if (!opened) return end('The browser blocked the sound. Press “Listen”.');
    player = opened;
    setVoiceSource(opened.level);

    const path = `/conversations/${chatId}/messages/${messageId}/listen`;
    for await (const event of apiStream<ListenEvent>(path, undefined, mine.signal)) {
      if (!isMine()) return;
      if (event.type === 'sound') opened.add(event.sound);
      else if (event.type === 'done') {
        isCut = event.isCut;
        opened.finish();
        return;
      } else throw new ApiRequestError(event.message, 200, event.code);
    }
    throw new Error('the voice ended too early');
  } catch (error) {
    if (!isMine()) return;
    const code = error instanceof ApiRequestError ? error.code : undefined;
    // Another device or window took over. That was the person, so it is no problem.
    if (code === 'VOICE_MOVED_ON') return end();
    // Nobody asked for it, so nobody needs to hear that a table cannot be read.
    if (code === 'NOTHING_TO_SAY' && isAutomatic) return end();
    end(messageFor(error instanceof Error ? error : new Error()));
  }
}

export function pauseListening(): void {
  const { step } = useListen.getState();
  // Also between two sentences, when the next one is not ready.
  if (!player || step === 'idle' || step === 'paused') return;
  player.pause();
  useListen.setState({ step: 'paused' });
}

export function continueListening(): void {
  if (!player || useListen.getState().step !== 'paused') return;
  player.resume();
  useListen.setState({ step: player.hasSound() ? 'speaking' : 'loading' });
}

/** The microphone would hear Nexora, so opening it ends the speech. */
export function setMicrophoneOn(isMicrophoneOn: boolean): void {
  if (isMicrophoneOn) stopListening();
  if (useListen.getState().isMicrophoneOn !== isMicrophoneOn) {
    useListen.setState({ isMicrophoneOn });
  }
}

/** Reads a new answer, if the person wants that and nothing else is being read. */
export function readNewAnswer(place: AnswerPlace): void {
  const { step } = useListen.getState();
  if (useReadAloud.getState().isOn && step === 'idle') void startListening(place, true);
}

/** Call this in the click that asks for an answer, so that the browser allows the sound. */
export function prepareToRead(): void {
  if (useReadAloud.getState().isOn) wakeSpeaker();
}

// Logging out, or somebody else logging in from another window.
useSession.subscribe(({ session }, before) => {
  if (session?.user.id !== before.session?.user.id) {
    stopListening();
    useListen.setState({ messageId: undefined, note: undefined });
  }
});
