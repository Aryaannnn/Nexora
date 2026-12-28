import type { MessagesRepository } from '../chat/messages.repository.js';
import type { TasksRepository } from '../tasks/tasks.repository.js';

/** Turns approved plans into tasks. */
export interface Plans {
  /**
   * Finishes every plan that this person has said yes to. Usually there is none.
   *
   * MongoDB runs here as a single server, which cannot save several tasks in one step.
   * So the "yes" is saved first, on the plan itself. Then the tasks are saved, and then
   * the plan is marked as added. If the computer stops in between, the "yes" is still
   * there, and the next look at the chat or the tasks finishes the work. Each step has
   * a fixed ID, so doing it again never makes a second task.
   */
  finish: (userId: string) => Promise<void>;
  /** True if tasks from an earlier plan for this message are still there. */
  wasAdded: (userId: string, questionId: string) => Promise<boolean>;
}

export function createPlans(
  messages: Pick<MessagesRepository, 'findPlansToAdd' | 'markPlanAdded'>,
  tasks: Pick<TasksRepository, 'addPlan' | 'hasPlanFrom'>,
): Plans {
  const running = new Map<string, Promise<void>>();

  async function addAll(userId: string): Promise<void> {
    for (const found of await messages.findPlansToAdd(userId)) {
      await tasks.addPlan(userId, found.plan.steps, found.questionId);
      await messages.markPlanAdded(userId, found.messageId, found.toolId);
    }
  }

  return {
    // One at a time for each person. Otherwise a slow second run could bring back a
    // task that was deleted right after the first run.
    finish: async (userId) => {
      const before = running.get(userId) ?? Promise.resolve();
      const work = before.catch(() => {}).then(() => addAll(userId));
      running.set(userId, work);
      try {
        await work;
      } finally {
        if (running.get(userId) === work) running.delete(userId);
      }
    },

    wasAdded: (userId, questionId) => tasks.hasPlanFrom(userId, questionId),
  };
}
