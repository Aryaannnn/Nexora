import type { AddTask, ChangeTask, Task } from '@assistant/contracts';
import { AppError } from '../../shared/app-error.js';
import type { Plans } from '../cards/plans.js';
import { OPEN_LIMIT, type StoredTask, type TasksRepository } from './tasks.repository.js';

export interface TasksService {
  list: (userId: string) => Promise<Task[]>;
  add: (userId: string, task: AddTask) => Promise<Task>;
  change: (userId: string, id: string, changes: ChangeTask) => Promise<Task>;
  delete: (userId: string, id: string) => Promise<void>;
}

/** What a person does with their tasks on the Tasks page. */
export function createTasksService(
  tasks: TasksRepository,
  plans: Pick<Plans, 'finish'>,
): TasksService {
  return {
    list: async (userId) => {
      await plans.finish(userId); // Never show half a study plan.
      return (await tasks.list(userId)).map(toTask);
    },

    add: async (userId, task) => {
      const isFull = (await tasks.countOpen(userId)) >= OPEN_LIMIT;
      const added = isFull ? undefined : await tasks.add(userId, task);
      if (added) return toTask(added);
      throw new AppError(
        409,
        'TOO_MANY_TASKS',
        `You have ${OPEN_LIMIT} open tasks. Complete or delete some first.`,
      );
    },

    change: async (userId, id, changes) => {
      const changed = await tasks.change(userId, id, changes);
      if (!changed) throw notFound();
      return toTask(changed);
    },

    delete: async (userId, id) => {
      if (!(await tasks.delete(userId, id))) throw notFound();
    },
  };
}

/** Someone else's task gets the same answer as one that never existed. */
const notFound = () => new AppError(404, 'TASK_NOT_FOUND', 'This task does not exist.');

function toTask({ id, title, due, priority, isDone }: StoredTask): Task {
  return { id, title, due, priority, isDone };
}
