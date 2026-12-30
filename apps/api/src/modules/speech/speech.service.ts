import type { HeardSpeech, Transcript } from '@assistant/contracts';
import { AppError } from '../../shared/app-error.js';
import { checkRecording } from './recording.js';

export type Language = 'auto' | 'en' | 'hi';

/** Asks the AI service to write down a recording. */
export type Listen = (
  sound: Buffer,
  language: Language,
  options: { requestId: string; stopped: AbortSignal },
) => Promise<HeardSpeech>;

/**
 * "new-chat": voice mode was opened, and the first question will begin a chat. This one
 * takes until the chat model is ready, up to a few minutes.
 * "listening": the person can speak now. "closed": nobody needs the voice any more.
 */
export type VoiceStep = 'new-chat' | 'listening' | 'closed';

/** Lets the AI service load its models before they are needed. Never fails. */
export type PrepareVoice = (step: VoiceStep) => Promise<void>;

export interface SpeechService {
  prepare: PrepareVoice;
  /**
   * Turns one recording into text. The recording is only in memory, and nothing about it
   * is saved. `receive` is called after the check that this person has no other one.
   */
  transcribe: (
    userId: string,
    receive: () => Promise<Buffer>,
    language: Language,
    options: { requestId: string; stopped: AbortSignal },
  ) => Promise<Transcript>;
}

const PROBLEMS: Record<NonNullable<HeardSpeech['problem']>, () => AppError> = {
  silence: () =>
    new AppError(
      422,
      'NO_SPEECH',
      'I heard no speech. Check the microphone, and try again a little closer to it.',
    ),
  damaged: () =>
    new AppError(422, 'RECORDING_DAMAGED', 'This recording is broken. Please try again.'),
  'too-long': () =>
    new AppError(413, 'RECORDING_TOO_LONG', 'A recording can have at most 60 seconds.'),
  'model-missing': () =>
    new AppError(
      503,
      'SPEECH_MODEL_MISSING',
      'The speech model is missing. On the computer with Nexora, run this once: docker compose run --rm speech-model',
    ),
  'too-hard': () =>
    new AppError(
      504,
      'SPEECH_TOO_SLOW',
      'This took too long or too much memory. Please try a shorter recording.',
    ),
};

export function createSpeechService(
  listen: Listen,
  prepare: PrepareVoice,
): SpeechService {
  const busy = new Set<string>();

  return {
    prepare,

    transcribe: async (userId, receive, language, options) => {
      // One recording can fill a processor for many seconds.
      if (busy.has(userId)) {
        throw new AppError(
          409,
          'SPEECH_BUSY',
          'Nexora is still writing down your last recording. Please wait a moment.',
        );
      }
      busy.add(userId);
      try {
        const sound = await receive();
        checkRecording(sound);
        const heard = await listen(sound, language, options);
        if (heard.problem) throw PROBLEMS[heard.problem]();
        return { text: heard.text, language: heard.language };
      } finally {
        busy.delete(userId);
      }
    },
  };
}
