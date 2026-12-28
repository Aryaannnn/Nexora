import { ANSWERS } from '../data/sample';

export interface AnswerRequest {
  question: string;
  signal: AbortSignal;
  /** Called with each new piece of text. */
  onText: (piece: string) => void;
}

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(new DOMException('Stopped', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop);
      resolve();
    }, ms);
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });

/**
 * The one place where text answers come from. Here it plays a prepared answer.
 *
 * To connect the real app, replace the body with a request to
 * POST /api/v1/conversations/:id/messages and call `onText` for every "text" event.
 * No screen has to change.
 */
export async function streamAnswer({ question, signal, onText }: AnswerRequest) {
  await wait(900, signal);
  // Split after each space, so that joining the pieces gives the same text back.
  for (const piece of pickAnswer(question).split(/(?<=\s)/)) {
    onText(piece);
    await wait(18 + Math.random() * 28, signal);
  }
}

export function pickAnswer(question: string): string {
  const text = question.toLowerCase();
  if (/code|function|script|debug|typescript|python/.test(text)) return ANSWERS.code;
  if (/document|summar|brief|notes|pdf|file/.test(text)) return ANSWERS.documents;
  if (/task|plan|today|afternoon|day/.test(text)) return ANSWERS.tasks;
  if (/explain|how .*work|artificial|\bai\b/.test(text)) return ANSWERS.ai;
  return ANSWERS.other;
}
