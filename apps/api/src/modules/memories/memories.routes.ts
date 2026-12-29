import type { AddMemory, ChangeMemory, MemorySettings } from '@assistant/contracts';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { requireUser } from '../../middleware/require-user.js';
import { AppError } from '../../shared/app-error.js';
import { parse } from '../../shared/parse.js';
import type { AuthService } from '../auth/auth.service.js';
import type { MemoriesService } from './memories.service.js';

const NO_TEXT = 'Write what Nexora should remember.';
const NO_TYPE = 'Choose a type: about me, preference, goal or project.';

const text = z
  .string(NO_TEXT)
  .trim()
  .min(1, NO_TEXT)
  .max(300, 'Use at most 300 characters. One memory is one short fact.');
const type = z.enum(['about-me', 'preference', 'goal', 'project'], NO_TYPE);

const addSchema = z.object({ text, type }) satisfies z.ZodType<AddMemory>;
const changeSchema = z
  .object({
    text: text.exactOptional(),
    type: type.exactOptional(),
    isPaused: z.boolean().exactOptional(),
  })
  .refine((changes) => Object.keys(changes).length > 0, 'There is nothing to change.');
changeSchema satisfies z.ZodType<ChangeMemory>;
const settingsSchema = z.object({
  isOn: z.boolean(),
}) satisfies z.ZodType<MemorySettings>;

/** /api/v1/memories: a person's own memories, and nobody else's. */
export function memoryRoutes(auth: AuthService, memories: MemoriesService): Router {
  const router = Router();

  router.use(requireUser(auth), (_req, res, next) => {
    res.setHeader('cache-control', 'no-store'); // Memories are private.
    next();
  });

  router.get('/', async (req, res) => {
    res.json(await memories.list(userId(req)));
  });

  router.post('/', async (req, res) => {
    res.status(201).json(await memories.add(userId(req), parse(addSchema, req.body)));
  });

  // An address of its own. DELETE without an ID would be a dangerous slip of a program.
  router.post('/delete-all', async (req, res) => {
    await memories.deleteAll(userId(req));
    res.status(204).end();
  });

  router.get('/settings', async (req, res) => {
    res.json({ isOn: await memories.isOn(userId(req)) } satisfies MemorySettings);
  });

  router.patch('/settings', async (req, res) => {
    const settings = parse(settingsSchema, req.body);
    await memories.setOn(userId(req), settings.isOn);
    res.json(settings);
  });

  router.patch('/:id', async (req, res) => {
    const changes = parse(changeSchema, req.body);
    res.json(await memories.change(userId(req), req.params.id, changes));
  });

  router.delete('/:id', async (req, res) => {
    await memories.delete(userId(req), req.params.id);
    res.status(204).end();
  });

  return router;
}

/** Always from the checked token, never from anything else in the request. */
function userId(req: Request): string {
  if (!req.user) throw new AppError(401, 'NOT_LOGGED_IN', 'Please log in to continue.');
  return req.user.id;
}
