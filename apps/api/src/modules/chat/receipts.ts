import type {
  AnswerRecord,
  ChangedTasks,
  Receipt,
  RefusedStep,
  ToolUse,
  UsedTool,
} from '@assistant/contracts';
import { isRealChange, type TaskAccess } from '../tasks/task-tools.js';

/**
 * Asks the AI service what it wrote down during an answer. Gives nothing if that is not
 * possible: the answer counts more, and the receipt then says that it does not know.
 */
export type CollectRecord = (requestId: string) => Promise<AnswerRecord | undefined>;

interface Facts {
  record: AnswerRecord | undefined;
  /** What Node.js knows itself, also without a record. */
  tools: Iterable<ToolUse>;
  access: Pick<TaskAccess, 'changes' | 'notes'>;
  memories: { given: number; refused: readonly RefusedStep[] };
  outcome: Receipt['outcome'];
  startedAt: number;
}

/** Puts together what both services wrote down. Counts and names only, no private text. */
export function writeReceipt(facts: Facts): Receipt {
  const { record, tools, access, memories, outcome, startedAt } = facts;
  const documentIds = record?.documentIds ?? [];
  const now = Date.now();
  return {
    state: stateOf(record),
    outcome,
    finishedAt: new Date(now).toISOString(),
    durationMs: Math.max(0, now - startedAt),
    model: record?.model ?? null,
    modelCalls: record?.modelCalls ?? null,
    tools: count(record?.tools ?? namesOf(tools)).map(([name, count]) => ({
      name,
      count,
    })),
    documentIds,
    // Without a call to the model, it got nothing.
    memories: record?.modelCalls === 0 ? 0 : memories.given,
    sent: record?.sent ?? [],
    changed: count(
      [...access.changes.values()].filter(isRealChange).map(({ kind }) => kind),
    ).map(([kind, count]) => ({ kind: kind as ChangedTasks['kind'], count })),
    isLocked: access.notes.isLocked || documentIds.length > 0,
    refused: addUp([
      ...(record?.refused ?? []),
      ...access.notes.refused,
      ...memories.refused,
    ]),
  };
}

/** Says "nothing" only if the record is complete and nothing even tried to connect. */
function stateOf(record: AnswerRecord | undefined): Receipt['state'] {
  if (record?.sent.some(({ result }) => result === 'sent')) return 'something-left';
  return record?.isComplete && record.sent.length === 0 ? 'nothing-left' : 'not-known';
}

const namesOf = (tools: Iterable<ToolUse>): UsedTool['name'][] =>
  [...tools].flatMap(({ name }) =>
    name === 'unfinished' || name === 'memory_page' ? [] : name,
  );

function count<T>(all: readonly T[]): [T, number][] {
  const counts = new Map<T, number>();
  for (const one of all) counts.set(one, (counts.get(one) ?? 0) + 1);
  return [...counts];
}

function addUp(steps: RefusedStep[]): RefusedStep[] {
  const sums = new Map<string, RefusedStep>();
  for (const step of steps) {
    const key = `${step.what} ${step.reason}`;
    const count = (sums.get(key)?.count ?? 0) + step.count;
    sums.set(key, { ...step, count });
  }
  return [...sums.values()];
}
