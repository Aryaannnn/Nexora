import type { AddTask, ChangeTask, Reminder, Task } from '@assistant/contracts';
import { AppError } from '../../shared/app-error.js';
import { startReminder, type Schedule } from '../reminders/schedule.js';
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

    add: async (userId, { reminder, ...task }) => {
      const schedule = reminder && scheduleFor(reminder);
      const isFull = (await tasks.countOpen(userId)) >= OPEN_LIMIT;
      const added = isFull
        ? undefined
        : await tasks.add(userId, task, undefined, schedule);
      if (added) return toTask(added);
      throw new AppError(
        409,
        'TOO_MANY_TASKS',
        `You have ${OPEN_LIMIT} open tasks. Complete or delete some first.`,
      );
    },

    change: async (userId, id, { reminder, ...changes }) => {
      const changed = await tasks.change(userId, id, {
        ...changes,
        ...(reminder !== undefined && { reminder: reminder && scheduleFor(reminder) }),
      });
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

function scheduleFor(reminder: Reminder): Schedule {
  // Setting it for this very minute is fine.
  const schedule = startReminder(reminder, new Date(Date.now() - 60_000));
  if (schedule) return schedule;
  const message = 'Choose a reminder that is still to come, at most 5 years ahead.';
  throw new AppError(400, 'REMINDER_TIME', message);
}

function toTask(task: StoredTask): Task {
  const { id, title, due, priority, isDone, reminder, remindsAt } = task;
  return {
    ...{ id, title, due, priority, isDone },
    ...(reminder && { reminder }),
    ...(remindsAt && { remindsAt }),
  };
}
