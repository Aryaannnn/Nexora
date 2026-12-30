import type { ListenEvent, ReadAloud, VoiceEvent } from '@assistant/contracts';
import { AppError } from '../../shared/app-error.js';
import type { MessagesRepository } from '../chat/messages.repository.js';
import { spokenText } from './spoken-text.js';

/** Asks the AI service to say something, sentence by sentence. */
export type Say = (
  text: ReadAloud,
  options: { requestId: string; stopped: AbortSignal },
) => AsyncGenerator<VoiceEvent>;

export interface VoiceService {
  /**
   * Reads one saved answer aloud. The sound goes to `emit` and is not kept. A problem
   * before the first sound is thrown.
   */
  read: (
    userId: string,
    place: { conversationId: string; messageId: string },
    emit: (event: ListenEvent) => void,
    options: { requestId: string; stopped: AbortSignal },
  ) => Promise<void>;
}

const PROBLEMS = {
  'model-missing': () =>
    new AppError(
      503,
      'VOICE_MISSING',
      'The voice is missing. On the computer with Nexora, run this once: docker compose run --rm voice-model',
    ),
  'too-hard': () =>
    new AppError(
      504,
      'VOICE_FAILED',
      'Reading aloud took too much time or memory. Please try again.',
    ),
  busy: () =>
    new AppError(
      409,
      'VOICE_BUSY',
      'Nexora is reading aloud for somebody else. Please try again in a moment.',
    ),
};
const movedOn = () =>
  new AppError(409, 'VOICE_MOVED_ON', 'Nexora is reading another answer now.');

export function createVoiceService(
  messages: Pick<MessagesRepository, 'find'>,
  say: Say,
): VoiceService {
  /** What each person listens to now, on any device. */
  const running = new Map<string, AbortController>();

  return {
    read: async (userId, { conversationId, messageId }, emit, options) => {
      const message = await messages.find(userId, conversationId, messageId);
      // The same words for a stranger's answer as for one that never existed.
      if (message?.role !== 'assistant') {
        throw new AppError(404, 'ANSWER_NOT_FOUND', 'This answer does not exist.');
      }
      const { sentences, isCut } = spokenText(message.content);
      const [first, ...others] = sentences;
      if (!first) {
        throw new AppError(
          422,
          'NOTHING_TO_SAY',
          'There is nothing to read aloud here, only things like code or tables.',
        );
      }

      // One voice for each person. The newest click wins.
      running.get(userId)?.abort();
      const mine = new AbortController();
      running.set(userId, mine);
      const stopped = AbortSignal.any([options.stopped, mine.signal]);
      try {
        for await (const event of say(
          { sentences: [first, ...others] },
          { requestId: options.requestId, stopped },
        )) {
          stopped.throwIfAborted();
          if (event.type === 'failed') throw PROBLEMS[event.reason]();
          emit(event.type === 'done' ? { type: 'done', isCut } : event);
        }
      } catch (error) {
        throw mine.signal.aborted ? movedOn() : error;
      } finally {
        if (running.get(userId) === mine) running.delete(userId);
      }
    },
  };
}
