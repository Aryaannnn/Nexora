import type { AnswerReminder, Reminder } from '@assistant/contracts';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { onlyOurServices } from '../../middleware/only-our-services.js';
import { requireUser } from '../../middleware/require-user.js';
import { AppError } from '../../shared/app-error.js';
import { parse } from '../../shared/parse.js';
import { isTimeZone } from '../../shared/time-zone.js';
import type { AuthService } from '../auth/auth.service.js';
import type { RemindersService } from './reminders.service.js';

/** The parts of a reminder, checked. The Tasks page and the chat tool send the same. */
export const reminderParts = {
  day: z.iso.date('Choose a day that exists.'), // Refuses 30 February.
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Choose a time.'),
  timeZone: z.string().max(64).refine(isTimeZone, 'This time zone does not exist.'),
  weekdays: z
    .array(z.number().int().min(1).max(7))
    .max(7)
    .refine((days) => new Set(days).size === days.length, 'Choose each weekday once.'),
};
export const reminderSchema = z.object(reminderParts) satisfies z.ZodType<Reminder>;

const answerSchema = z.object({
  action: z.enum(['done', 'later', 'tomorrow']),
}) satisfies z.ZodType<AnswerReminder>;

/** /api/v1/reminders: a person's own reminders, and nobody else's. */
export function reminderRoutes(auth: AuthService, reminders: RemindersService): Router {
  const router = Router();

  router.use(requireUser(auth), (_req, res, next) => {
    res.setHeader('cache-control', 'no-store'); // Tasks are private.
    next();
  });

  router.get('/', async (req, res) => {
    res.json(await reminders.list(userId(req)));
  });

  router.post('/:id/answer', async (req, res) => {
    const id = parse(z.uuid(), req.params.id);
    const { action } = parse(answerSchema, req.body);
    res.json(await reminders.answer(userId(req), id, action));
  });

  return router;
}

/** /internal/reminders: the worker asks every few seconds. It learns nothing from it. */
export function reminderClockRoutes(
  reminders: Pick<RemindersService, 'ringDue'>,
  secret: string,
): Router {
  const router = Router();
  router.use(onlyOurServices(secret));
  router.post('/due', async (_req, res) => {
    await reminders.ringDue();
    res.status(204).end();
  });
  return router;
}

/** Always from the checked token, never from anything else in the request. */
function userId(req: Request): string {
  if (!req.user) throw new AppError(401, 'NOT_LOGGED_IN', 'Please log in to continue.');
  return req.user.id;
}
