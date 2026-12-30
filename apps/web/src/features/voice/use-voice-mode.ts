import type { Message, Transcript } from '@assistant/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { apiSend, apiSendSound } from '../../shared/api-client';
import { ApiRequestError, messageFor } from '../../shared/http';
import { useSession } from '../../shared/session-store';
import { newMessage, type NewMessage } from '../chat/new-message';
import {
  loadChat,
  useChat,
  useCreateChat,
  useKeys,
  useSendMessage,
  type Chat,
} from '../chat/use-chat';
import {
  MAX_SECONDS,
  MicrophoneError,
  openMicrophone,
  type Microphone,
} from '../speech/microphone';
import {
  continueListening,
  setMicrophoneOn,
  startListening,
  stopListening,
  useListen,
} from '../speech/use-listen';
import { savedLanguage, saveLanguage, type SpokenLanguage } from '../speech/use-speech';
import { setVoiceLevel } from '../speech/voice-level';
import { createEar } from './end-of-speech';
import { wasJustClicked } from './open-click';

export const SEND_AFTER_MS = 2000;
export const PAUSE_AFTER_SECONDS = 30;
const MOST_NOISES = 3;
// Quiet speech may not be noticed. A tap on the orb still finds it here.
const KEEP_SECONDS = 10;
const CHECK_AGAIN_MS = 3000;
// The last sound may still be on its way through the speaker.
const AFTER_SPEECH_MS = 250;

export type Step =
  | 'ready' // Nobody has clicked on this page yet.
  | 'preparing' // The chat model gets ready for a new chat.
  | 'starting' // The browser may ask for permission now.
  | 'listening'
  | 'writing'
  | 'checking' // The words are there, and will be sent in a moment.
  | 'editing'
  | 'thinking'
  | 'speaking'
  | 'choosing' // A card waits for a click.
  | 'paused'
  | 'muted';

interface State {
  step: Step;
  /** What the person said last. */
  words: string;
  note?: { text: string; isProblem: boolean };
  /** The answer that is shown. */
  answerId?: string;
  canTryAgain?: boolean;
}

/** What may still be done after a pause. */
interface Unfinished {
  message?: NewMessage;
  answer?: Message;
}

/** Cards that change something only after a click. */
export const needsClick = ({ tools }: Pick<Message, 'tools'>) =>
  tools.some(
    ({ memory, plan }) => memory?.status === 'waiting' || plan?.status === 'waiting',
  );

/** Only makes the next step faster, so nobody needs to hear about a failure. */
const prepare = (step: 'new-chat' | 'listening' | 'closed') =>
  apiSend<void>('PUT', `/speech/ready?step=${step}`).catch(() => {});

export type VoiceMode = ReturnType<typeof useVoiceMode>;

/**
 * A spoken conversation: listen, write down, send, read aloud, and listen again. It uses
 * the same requests as the chat page. What was said gets no other rights than typed text.
 */
export function useVoiceMode(
  openChatId: string | undefined,
  onChat: (chatId: string) => void,
) {
  const client = useQueryClient();
  const keys = useKeys();
  const create = useCreateChat();
  const send = useSendMessage();
  const [state, setState] = useState<State>({ step: 'ready', words: '' });
  const [isMuted, setIsMuted] = useState(false);
  const [language, setLanguage] = useState<SpokenLanguage>(savedLanguage);

  const chatId = useRef(openChatId);
  const listenToRoom = useRef(createEar());
  const microphone = useRef<Microphone>(undefined);
  const request = useRef<AbortController>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const isOpen = useRef(true);
  const noises = useRef(0);
  const unfinished = useRef<Unfinished>({});
  // Each thing that begins ends the one before. What comes late from that is ignored.
  const current = useRef(0);
  const latest = useRef({ state, isMuted, language });
  // In a layout effect, so that even a key pressed at this very moment sees the new state.
  useLayoutEffect(() => {
    latest.current = { state, isMuted, language };
  });

  /** Ends everything at once: the microphone, the voice, and the work on the server. */
  function begin(): () => boolean {
    const mine = (current.current += 1);
    clearTimeout(timer.current);
    microphone.current?.cancel();
    microphone.current = undefined;
    request.current?.abort();
    request.current = undefined;
    setVoiceLevel(0);
    stopListening();
    setMicrophoneOn(false);
    return () => current.current === mine;
  }

  function show(step: Step, change: Partial<State> = {}) {
    // A note belongs to one step only.
    setState((now) => ({ ...now, note: undefined, canTryAgain: false, ...change, step }));
  }

  function pause(text?: string, isProblem = false, canTryAgain = false) {
    begin();
    show('paused', { note: text ? { text, isProblem } : undefined, canTryAgain });
  }
  const failed = (error: unknown, canTryAgain = false) =>
    pause(
      error instanceof MicrophoneError
        ? error.message
        : messageFor(error instanceof Error ? error : new Error()),
      true,
      canTryAgain,
    );

  /**
   * Before a new chat, the chat model reads its instructions. If it did that while the
   * person speaks, writing the words down would take a minute instead of some seconds.
   */
  async function start() {
    if (chatId.current) return void listen();
    const isMine = begin();
    show('preparing');
    await prepare('new-chat');
    if (isMine()) void listen();
  }

  async function listen(note?: State['note']) {
    const isMine = begin();
    unfinished.current = {};
    // Nobody sees the sign for the microphone in a hidden tab.
    if (document.hidden) return pause();
    setMicrophoneOn(true);
    show('starting', { note });
    const hear = listenToRoom.current();
    let spokenAt: number | undefined;
    try {
      const opened = await openMicrophone({
        onSound: (seconds, level) => {
          const mic = microphone.current;
          if (!isMine() || !mic) return;
          setVoiceLevel(level);
          const hearing = hear(seconds, level);
          if (hearing === 'waiting') {
            mic.forgetAllBut(KEEP_SECONDS);
            if (seconds >= PAUSE_AFTER_SECONDS) {
              pause('I heard nothing for a while, so the microphone is off.');
            }
            return;
          }
          spokenAt ??= seconds;
          const isFull = seconds - spokenAt >= MAX_SECONDS - KEEP_SECONDS;
          if (hearing === 'over' || isFull) void writeDown();
        },
        onEnd: () => {
          if (isMine()) pause('The microphone was switched off.', true);
        },
      });
      if (!isMine()) return opened.cancel();
      microphone.current = opened;
      show('listening', { note });
      void prepare('listening');
    } catch (error) {
      if (isMine()) failed(error);
    }
  }

  async function writeDown() {
    const recorded = microphone.current;
    if (!recorded) return;
    microphone.current = undefined; // So that `begin` does not throw the sound away.
    const isMine = begin();
    const stopped = new AbortController();
    request.current = stopped;
    show('writing', { words: '', answerId: undefined });
    try {
      const sound = await recorded.finish();
      if (!isMine()) return;
      const path = `/speech?language=${latest.current.language}`;
      const { text } = await apiSendSound<Transcript>(path, sound, stopped.signal);
      if (!isMine()) return;
      noises.current = 0;
      show('checking', { words: text });
      timer.current = setTimeout(() => void ask(text), SEND_AFTER_MS);
    } catch (error) {
      if (!isMine()) return;
      if (!(error instanceof ApiRequestError && error.code === 'NO_SPEECH')) {
        return failed(error);
      }
      noises.current += 1;
      if (noises.current < MOST_NOISES) {
        return void listen({
          text: 'I heard no words. Please try again.',
          isProblem: false,
        });
      }
      noises.current = 0;
      pause('I hear only noise here, so the microphone is off.');
    }
  }

  function ask(content: string, again?: NewMessage) {
    const isMine = begin();
    const words = content.trim();
    if (!words) return void listen();
    const message = again ?? { ...newMessage(words, 'auto'), isSpoken: true };
    unfinished.current = { message };
    show('thinking', { words, answerId: undefined });
    void getAnswer(message, isMine);
  }

  async function getAnswer(message: NewMessage, isMine: () => boolean) {
    const userId = useSession.getState().session?.user.id;
    try {
      if (!chatId.current) {
        const { id } = await create.mutateAsync();
        // After Close, the words are still sent, as in the chat. But not after Stop, and
        // not for somebody else who has logged in.
        if (useSession.getState().session?.user.id !== userId) return;
        if (!isMine() && isOpen.current) return;
        chatId.current = id;
        if (isMine()) onChat(id);
      }
      const id = chatId.current;
      let problem: unknown;
      try {
        await send.mutateAsync({ action: 'send', chatId: id, message });
      } catch (error) {
        problem = error;
      }
      const answer = await findAnswer(id, message.id, isMine);
      if (!isMine()) return;
      if (!answer) throw problem ?? new Error('there is no answer');
      unfinished.current = { answer };
      show('thinking', { answerId: answer.id });
      if (document.hidden) return pause('The answer is ready. Tap the orb to hear it.');
      await speak(answer);
    } catch (error) {
      if (isMine()) failed(error, true);
    }
  }

  /** After a broken connection the server carries on, so it may still come. */
  async function findAnswer(id: string, questionId: string, isMine: () => boolean) {
    const answerIn = ({ messages }: Chat) => {
      const at = messages.findIndex((message) => message.id === questionId);
      return at < 0 ? undefined : messages[at + 1];
    };
    let chat = client.getQueryData<Chat>(keys.chat(id));
    const answer = chat && !chat.conversation.isAnswering && answerIn(chat);
    if (answer) return answer;
    for (;;) {
      chat = await loadChat(id);
      if (!isMine()) return undefined;
      client.setQueryData(keys.chat(id), chat);
      if (!chat.conversation.isAnswering) return answerIn(chat);
      await new Promise((resolve) => setTimeout(resolve, CHECK_AGAIN_MS));
      if (!isMine()) return undefined;
    }
  }

  async function speak(answer: Message) {
    const isMine = begin();
    show('speaking', { answerId: answer.id });
    await new Promise<void>((resolve) => {
      const end = useListen.subscribe(({ step }) => {
        if (step !== 'idle') return;
        end();
        resolve();
      });
      const place = { chatId: chatId.current!, messageId: answer.id };
      void startListening(place, true);
    });
    if (!isMine()) return;
    const { note } = useListen.getState();
    unfinished.current = {};
    if (note?.isProblem) return pause(note.text, true);
    if (needsClick(answer)) return show('choosing', { note });
    await new Promise((resolve) => setTimeout(resolve, AFTER_SPEECH_MS));
    if (isMine()) listenUnlessMuted(note);
  }

  function listenUnlessMuted(note?: State['note']) {
    if (latest.current.isMuted) {
      begin();
      show('muted', { note });
    } else void listen(note);
  }

  /** Ends an answer that is still being written. The server keeps the words so far. */
  function stopAnswer() {
    if (latest.current.state.step !== 'thinking' || !chatId.current) return;
    void apiSend<void>('POST', `/conversations/${chatId.current}/stop`).catch(() => {});
  }

  /** The one obvious thing to do now: a tap on the orb, or the space bar. */
  function tap() {
    const { message, answer } = unfinished.current;
    switch (latest.current.state.step) {
      case 'ready':
        return void start();
      case 'listening':
        return void writeDown();
      case 'checking':
        return ask(latest.current.state.words);
      case 'speaking':
        if (useListen.getState().step === 'paused') return continueListening();
        return listenUnlessMuted();
      case 'thinking':
        stopAnswer();
        return listenUnlessMuted();
      case 'paused':
        if (message) return ask(message.content, message);
        if (answer) return void speak(answer);
        break;
      case 'starting':
      case 'writing':
      case 'editing':
        return;
    }
    setIsMuted(false);
    void listen();
  }

  function stop() {
    stopAnswer();
    unfinished.current = {};
    pause();
  }

  function toggleMute() {
    const next = !latest.current.isMuted;
    setIsMuted(next);
    const { step } = latest.current.state;
    if (next && (step === 'listening' || step === 'starting')) {
      begin();
      show('muted');
    } else if (!next && step === 'muted') void listen();
  }

  // After the person has clicked on the card, the conversation goes on by itself.
  const chat = useChat(openChatId);
  const answer = chat.data?.messages.find(({ id }) => id === state.answerId);
  const hasChosen = state.step === 'choosing' && answer && !needsClick(answer);

  const actions = useRef({ begin, start, listenUnlessMuted, pause });
  useLayoutEffect(() => {
    actions.current = { begin, start, listenUnlessMuted, pause };
  });
  useEffect(() => {
    if (hasChosen) actions.current.listenUnlessMuted();
  }, [hasChosen]);

  useEffect(() => {
    isOpen.current = true;
    // React may mount this page twice. The browser must ask for permission only once.
    if (wasJustClicked()) {
      timer.current = setTimeout(() => void actions.current.start());
    }

    function notice() {
      if (!document.hidden) return;
      const { step } = latest.current.state;
      // An answer that is being written may go on. It is not read aloud then.
      if (
        [
          'ready',
          'preparing',
          'thinking',
          'choosing',
          'paused',
          'muted',
          'editing',
        ].includes(step)
      ) {
        return;
      }
      if (step === 'checking') {
        clearTimeout(timer.current);
        return setState((now) => ({ ...now, step: 'editing' }));
      }
      actions.current.pause('This page was hidden, so I stopped.');
    }
    document.addEventListener('visibilitychange', notice);
    const userId = useSession.getState().session?.user.id;
    const end = useSession.subscribe(({ session }) => {
      if (session?.user.id !== userId) actions.current.begin();
    });
    return () => {
      document.removeEventListener('visibilitychange', notice);
      end();
      isOpen.current = false;
      actions.current.begin();
      if (useSession.getState().session) void prepare('closed');
    };
  }, []);

  return {
    ...{ ...state, answer, chatError: chat.data ? null : chat.error },
    /** How far the voice of Nexora is. */
    speech: useListen((now) => now.step),
    ...{ isMuted, language, tap, stop, toggleMute },
    edit: () => {
      clearTimeout(timer.current);
      show('editing');
    },
    /** Throws the words away. */
    cancel: () => listenUnlessMuted(),
    ask: (words: string) => ask(words),
    /** The card stays in the chat. */
    later: () => listenUnlessMuted(),
    setLanguage: (next: SpokenLanguage) => {
      setLanguage(next);
      saveLanguage(next);
    },
  };
}
