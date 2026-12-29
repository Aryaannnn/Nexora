import type { ChatTool, ToolUse } from '@assistant/contracts';
import { randomUUID } from 'node:crypto';
import type { StoredMessage } from '../chat/messages.repository.js';

/** A tool as the AI service tells it: without IDs, versions or decisions. */
export type AiTool = Omit<ChatTool, 'type'>;

const ADDRESS = /[^\s@<>()[\]{},;:"'`\\/?&=%]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu;

/** Email addresses that the person wrote in this chat, in a message or on a card. */
export function addressesIn(history: StoredMessage[]): Set<string> {
  const texts = history.flatMap(({ role, content, tools }) =>
    role === 'user' ? [content] : tools.map(({ email }) => email?.to ?? ''),
  );
  return new Set(texts.flatMap((text) => text.toLowerCase().match(ADDRESS) ?? []));
}

/** Gives a new card what only Node.js decides. */
export function toToolUse(
  { id, name, input, status, email, plan, search }: AiTool,
  known: { addresses: ReadonlySet<string>; wasPlanAdded: boolean },
): ToolUse {
  return {
    ...{ id, name, input, status },
    ...(search && { search }),
    ...(email && {
      email: {
        ...email,
        // The model may invent an address, and a stranger would get the email.
        to: known.addresses.has(email.to.trim().toLowerCase()) ? email.to.trim() : '',
        version: 1,
      },
    }),
    ...(plan && {
      plan: {
        goal: plan.goal,
        steps: plan.steps.map((step) => ({ id: randomUUID(), ...step })) as [
          { id: string; title: string; due: string },
        ],
        version: 1,
        status: 'waiting' as const,
        wasAddedBefore: known.wasPlanAdded,
      },
    }),
  };
}

/** A finished draft or plan. It matters even if there is no text next to it. */
export const isCard = ({ email, plan }: ToolUse) =>
  email !== undefined || plan !== undefined;

/**
 * A suggested memory is only an extra. It never replaces the answer to the question, so it
 * does not count as one, except after Stop.
 */
export const hasMemory = ({ memory }: ToolUse) => memory !== undefined;

/** Tells the model what is on the cards of an earlier answer. */
export function describeCards(tools: ToolUse[], isNewest: boolean): string {
  return tools
    .filter(isCard)
    .map(({ email, plan }) => {
      if (email) {
        const title = `(Card with an email draft: ${email.subject})`;
        if (!isNewest) return title;
        return `${title}\nTo: ${email.to || 'nobody yet'}\n${email.text}`;
      }
      if (!plan) return '';
      const status = plan.status === 'waiting' ? 'not added' : plan.status;
      const title = `(Card with a study plan: ${plan.goal}. Tasks: ${status})`;
      if (!isNewest) return title;
      return [title, ...plan.steps.map((step) => `${step.due}: ${step.title}`)].join(
        '\n',
      );
    })
    .join('\n\n');
}
