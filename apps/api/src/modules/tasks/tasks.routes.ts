import type {
  AddTask,
  ChangeTask,
  ToolAddTask,
  ToolCompleteTask,
  ToolListTasks,
} from '@assistant/contracts';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { requireUser } from '../../middleware/require-user.js';
import { AppError } from '../../shared/app-error.js';
import { parse } from '../../shared/parse.js';
import type { AuthService } from '../auth/auth.service.js';
import type { TaskTools } from './task-tools.js';
import type { TasksService } from './tasks.service.js';

const NO_TITLE = 'Write what needs to be done.';
const NO_DATE = 'Choose a date that exists.';
const NO_PRIORITY = 'Choose a priority: low, medium or high.';

const title = z
  .string(NO_TITLE)
  .trim()
  .min(1, NO_TITLE)
  .max(120, 'Use a title with at most 120 characters.');
const day = z.iso.date(NO_DATE); // Refuses 30 February.
const due = day.nullable();
const priority = z.enum(['low', 'medium', 'high'], NO_PRIORITY);

const addSchema = z.object({ title, due, priority }) satisfies z.ZodType<AddTask>;
const changeSchema = z.object({
  title: title.exactOptional(),
  due: due.exactOptional(),
  priority: priority.exactOptional(),
  isDone: z.boolean().exactOptional(),
}) satisfies z.ZodType<ChangeTask>;

/** /api/v1/tasks: a person's own tasks, and nobody else's. */
export function taskRoutes(auth: AuthService, tasks: TasksService): Router {
  const router = Router();

  router.use(requireUser(auth), (_req, res, next) => {
    res.setHeader('cache-control', 'no-store'); // Tasks are private.
    next();
  });

  router.get('/', async (req, res) => {
    res.json(await tasks.list(userId(req)));
  });

  router.post('/', async (req, res) => {
    res.status(201).json(await tasks.add(userId(req), parse(addSchema, req.body)));
  });

  router.patch('/:id', async (req, res) => {
    const changes = parse(changeSchema, req.body);
    res.json(await tasks.change(userId(req), req.params.id, changes));
  });

  router.delete('/:id', async (req, res) => {
    await tasks.delete(userId(req), req.params.id);
    res.status(204).end();
  });

  return router;
}

const toolId = z.number().int().min(1);
const toolListSchema = z.object({
  which: z.enum(['today', 'upcoming', 'open', 'done']),
  today: day,
}) satisfies z.ZodType<ToolListTasks>;
const toolAddSchema = z.object({
  toolId,
  title,
  due,
  priority: priority.nullable(),
}) satisfies z.ZodType<ToolAddTask>;
const toolCompleteSchema = z.object({
  toolId,
  title,
  due,
}) satisfies z.ZodType<ToolCompleteTask>;

/**
 * /internal/tasks: for the AI service, when Nexora uses a task tool. Every request needs
 * the signed pass of an answer that is being written. There is no way to delete here.
 */
export function taskToolRoutes(tools: TaskTools): Router {
  const router = Router();

  router.post('/list', async (req, res) => {
    res.json(await tools.list(passOf(req), parse(toolListSchema, req.body)));
  });

  router.post('/add', async (req, res) => {
    res.json(await tools.add(passOf(req), parse(toolAddSchema, req.body)));
  });

  router.post('/complete', async (req, res) => {
    res.json(await tools.complete(passOf(req), parse(toolCompleteSchema, req.body)));
  });

  return router;
}

const passOf = (req: Request): string =>
  /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1] ?? '';

/** Always from the checked token, never from anything else in the request. */
function userId(req: Request): string {
  if (!req.user) throw new AppError(401, 'NOT_LOGGED_IN', 'Please log in to continue.');
  return req.user.id;
}
