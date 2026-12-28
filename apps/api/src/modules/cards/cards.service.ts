import type {
  AnswerPlan,
  EditPlan,
  EmailDraft,
  Message,
  StudyPlan,
  ToolUse,
} from '@assistant/contracts';
import { AppError } from '../../shared/app-error.js';
import { todayIn } from '../../shared/time-zone.js';
import { toMessage } from '../chat/chat.service.js';
import type { ConversationsRepository } from '../chat/conversations.repository.js';
import type { MessagesRepository } from '../chat/messages.repository.js';
import { OPEN_LIMIT, type TasksRepository } from '../tasks/tasks.repository.js';
import type { Plans } from './plans.js';

/** Where a card is. The user's ID is never part of it: that comes from the login. */
export interface CardPlace {
  conversationId: string;
  messageId: string;
  toolId: number;
}

/**
 * What a person does with the cards in a chat. Only the browser gets here, with the
 * person's own login. The AI service has no address for any of this.
 */
export interface CardsService {
  editEmail: (userId: string, place: CardPlace, draft: EmailDraft) => Promise<Message>;
  editPlan: (userId: string, place: CardPlace, change: EditPlan) => Promise<Message>;
  answerPlan: (userId: string, place: CardPlace, answer: AnswerPlan) => Promise<Message>;
}

export function createCardsService(
  conversations: Pick<ConversationsRepository, 'find'>,
  messages: Pick<MessagesRepository, 'find' | 'changeEmail' | 'changePlan'>,
  tasks: Pick<TasksRepository, 'countOpen'>,
  plans: Plans,
): CardsService {
  /** Finds the message and its card, but only for their owner. */
  async function find(userId: string, place: CardPlace) {
    const { conversationId, messageId, toolId } = place;
    const [chat, message] = await Promise.all([
      conversations.find(userId, conversationId),
      messages.find(userId, conversationId, messageId),
    ]);
    const tool = message?.tools.find(({ id }) => id === toolId);
    if (!chat || !message || !tool) throw notFound();
    return { chat, message, tool };
  }

  /** A new answer could be about to replace this card. */
  function requireQuiet({ isAnswering }: { isAnswering: boolean }): void {
    if (!isAnswering) return;
    throw new AppError(
      409,
      'ALREADY_ANSWERING',
      'Nexora is still answering in this chat. Please wait for it to finish.',
    );
  }

  function requireWaiting({ plan }: ToolUse, version: number): StudyPlan {
    if (!plan) throw notFound();
    if (plan.status !== 'waiting') throw alreadyAnswered();
    if (plan.version !== version) throw changedElsewhere();
    return plan;
  }

  const show = async (userId: string, place: CardPlace) =>
    toMessage((await find(userId, place)).message);

  return {
    editEmail: async (userId, place, { version, ...draft }) => {
      const { chat, tool } = await find(userId, place);
      requireQuiet(chat);
      if (!tool.email) throw notFound();
      const email = { ...draft, version: version + 1 };
      if (!(await messages.changeEmail(userId, place, version, email))) {
        throw changedElsewhere();
      }
      return show(userId, place);
    },

    editPlan: async (userId, place, { version, steps }) => {
      const { chat, tool } = await find(userId, place);
      requireQuiet(chat);
      const plan = requireWaiting(tool, version);
      const known = new Set(plan.steps.map(({ id }) => id));
      const isOurs = steps.every(({ id }) => known.delete(id)); // Also refuses doubles.
      if (!isOurs) throw changedElsewhere();

      const inOrder = steps.toSorted((a, b) => a.due.localeCompare(b.due));
      const changed = {
        ...plan,
        steps: inOrder as StudyPlan['steps'],
        version: version + 1,
      };
      if (!(await messages.changePlan(userId, place, version, changed))) {
        throw changedElsewhere();
      }
      return show(userId, place);
    },

    answerPlan: async (userId, place, { choice, version, timeZone }) => {
      const status = choice === 'add' ? 'adding' : 'declined';
      const { chat, tool } = await find(userId, place);
      const isAnswered = tool.plan !== undefined && tool.plan.status !== 'waiting';
      if (!isAnswered) {
        requireQuiet(chat);
        const plan = requireWaiting(tool, version);
        if (choice === 'add') {
          requireDates(plan, todayIn(timeZone));
          if ((await tasks.countOpen(userId)) + plan.steps.length > OPEN_LIMIT) {
            throw tooMany();
          }
        }
        // This is the moment of the decision. It works for one click only, because the
        // database looks for a plan that is still waiting.
        await messages.changePlan(userId, place, version, { ...plan, status });
      }
      // The second click of a double click gets here too, and finds the same decision.
      if (choice === 'add') await plans.finish(userId);
      const message = await show(userId, place);
      const saved = message.tools.find(({ id }) => id === place.toolId)?.plan;
      if (saved?.status === 'waiting') throw changedElsewhere();
      if (saved?.status !== (choice === 'add' ? 'added' : 'declined')) {
        throw alreadyAnswered();
      }
      return message;
    },
  };
}

function requireDates({ steps }: StudyPlan, today: string): void {
  if (steps.every(({ due }) => due >= today)) return;
  throw new AppError(
    400,
    'DATE_IN_THE_PAST',
    'A step has a date in the past. Edit the plan and choose new dates.',
  );
}

/** Someone else's card gets the same answer as one that never existed. */
const notFound = () => new AppError(404, 'CARD_NOT_FOUND', 'This card does not exist.');

const alreadyAnswered = () =>
  new AppError(409, 'PLAN_ANSWERED', 'You already made a choice about this plan.');

const changedElsewhere = () =>
  new AppError(
    409,
    'CARD_CHANGED',
    'This card was changed in the meantime, for example in another tab. Look at it again.',
  );

const tooMany = () =>
  new AppError(
    409,
    'TOO_MANY_TASKS',
    `You can have ${OPEN_LIMIT} open tasks, and this plan does not fit. Complete or delete some first.`,
  );
