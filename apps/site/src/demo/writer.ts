import type { Message, Receipt, ToolUse } from '@assistant/contracts';
import type { PreparedAnswer, PreparedTool } from './prepared';

/** How far an answer has got. */
export interface Progress {
  text: string;
  /** Tools that have started, in order. */
  tools: { prepared: PreparedTool; isDone: boolean }[];
  sources: Message['sources'];
}

/** A tool as the page sees it. Its result is missing until it is done. */
export function toolAt({ tools }: Progress, index: number): ToolUse {
  const { prepared, isDone } = tools[index]!;
  const { name, input } = prepared.tool;
  return isDone
    ? { id: index, ...prepared.tool }
    : { id: index, name, input, status: 'running' };
}

/** A sample of what the real Nexora would write down. The demo itself sends nothing. */
export function sampleReceipt(
  { tools, text }: Progress,
  outcome: Receipt['outcome'],
  facts: { finishedAt: string; durationMs: number },
): Receipt {
  // The first request leaves when a tool starts, and the rest when it is done.
  const sent = tools.flatMap(({ prepared, isDone }) =>
    (prepared.sent ?? []).slice(0, isDone ? undefined : 1),
  );
  const done = tools.filter(({ isDone }) => isDone).map(({ prepared }) => prepared);
  const refused = done.flatMap((one) => one.refused ?? []);
  const wasRead = done.some(({ tool }) => tool.search && tool.search.places > 0);
  const names = tools.filter(({ prepared }) => !prepared.refused);
  return {
    state: sent.length > 0 ? 'something-left' : 'nothing-left',
    outcome,
    ...facts,
    model: 'qwen3.5:4b (sample, not running here)',
    modelCalls: tools.length + (text || tools.every(({ isDone }) => isDone) ? 1 : 0),
    tools: names.map(({ prepared }) => ({
      name: prepared.tool.name as Receipt['tools'][number]['name'],
      count: 1,
    })),
    documentIds: [],
    sent,
    changed: done.flatMap(({ tool }) => {
      const kind = tool.change?.kind;
      return kind === 'added' || kind === 'reminder-set' ? [{ kind, count: 1 }] : [];
    }),
    isLocked: wasRead,
    refused,
  };
}

export function messageFrom(
  id: string,
  progress: Progress,
  outcome: 'done' | 'stopped',
  facts: { createdAt: string; durationMs: number },
): Message {
  const { createdAt, durationMs } = facts;
  const receipt = sampleReceipt(progress, outcome, { finishedAt: createdAt, durationMs });
  receipt.documentIds = [...new Set(progress.sources.map((source) => source.documentId))];
  return {
    ...{ id, role: 'assistant', content: progress.text, createdAt, isCutOff: false },
    isStopped: outcome === 'stopped',
    // Whatever was still running when the person pressed Stop did not finish.
    tools: progress.tools.map(({ isDone }, index) =>
      isDone ? toolAt(progress, index) : { ...toolAt(progress, index), status: 'failed' },
    ),
    sources: progress.sources,
    receipt,
  };
}

/** The whole answer at once, for the chat that is there from the start. */
export const finishedAnswer = (id: string, answer: PreparedAnswer, createdAt: string) =>
  messageFrom(
    id,
    {
      text: answer.text,
      tools: (answer.tools ?? []).map((prepared) => ({ prepared, isDone: true })),
      sources: answer.sources ?? [],
    },
    'done',
    { createdAt, durationMs: 41_000 },
  );
