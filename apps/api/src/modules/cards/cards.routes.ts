import type {
  AnswerMemory,
  AnswerPlan,
  EditPlan,
  EmailDraft,
} from '@assistant/contracts';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { requireUser } from '../../middleware/require-user.js';
import { AppError } from '../../shared/app-error.js';
import { parse } from '../../shared/parse.js';
import { isTimeZone } from '../../shared/time-zone.js';
import type { AuthService } from '../auth/auth.service.js';
import { text, type } from '../memories/memories.routes.js';
import type { CardPlace, CardsService } from './cards.service.js';

const NO_TEXT = 'Write the text of the email.';
const NO_STEP = 'Write what to do in every step.';
const NO_STEPS = 'Keep between 1 and 10 steps.';
const NO_ADDRESS = 'Write one email address, or leave it empty.';
const NO_ZONE = 'This time zone is not known. Reload the page and try again.';

const version = z.number().int().min(1);

const emailSchema = z.object({
  to: z
    .string(NO_ADDRESS)
    .trim()
    .max(254, NO_ADDRESS)
    .refine((to) => to === '' || z.email().safeParse(to).success, NO_ADDRESS),
  // One line: a line break has no place in a subject.
  subject: z
    .string()
    .transform((subject) => subject.replace(/\s+/g, ' ').trim())
    .pipe(z.string().max(200, 'Use a subject with at most 200 characters.')),
  text: z
    .string(NO_TEXT)
    .trim()
    .min(1, NO_TEXT)
    .max(4000, 'Use a text with at most 4000 characters.'),
  version,
}) satisfies z.ZodType<EmailDraft>;

const step = z.object({
  id: z.uuid(),
  title: z
    .string(NO_STEP)
    .trim()
    .min(1, NO_STEP)
    .max(120, 'Use at most 120 characters for a step.'),
  due: z.iso.date('Choose a date that exists for every step.'),
});
const planSchema = z.object({
  version,
  steps: z.tuple([step], step, NO_STEPS).refine(({ length }) => length <= 10, NO_STEPS),
}) satisfies z.ZodType<EditPlan>;

const answerSchema = z.object({
  choice: z.enum(['add', 'decline']),
  version,
  timeZone: z.string(NO_ZONE).max(64, NO_ZONE).refine(isTimeZone, NO_ZONE),
}) satisfies z.ZodType<AnswerPlan>;

const memorySchema = z.object({
  choice: z.enum(['save', 'decline']),
  memoryId: z.uuid(),
  text,
  type,
}) satisfies z.ZodType<AnswerMemory>;

/** What a person does with a draft, a plan or a suggested memory. Nothing here can send an email. */
export function cardRoutes(auth: AuthService, cards: CardsService): Router {
  const router = Router();
  const card = '/:id/messages/:messageId/cards/:toolId';

  router.use(card, requireUser(auth), (_req, res, next) => {
    res.setHeader('cache-control', 'no-store'); // Cards are private.
    next();
  });

  router.patch(`${card}/email`, async (req, res) => {
    const draft = parse(emailSchema, req.body);
    res.json(await cards.editEmail(userId(req), placeOf(req.params), draft));
  });

  router.patch(`${card}/plan`, async (req, res) => {
    const change = parse(planSchema, req.body);
    res.json(await cards.editPlan(userId(req), placeOf(req.params), change));
  });

  router.post(`${card}/plan/answer`, async (req, res) => {
    const answer = parse(answerSchema, req.body);
    res.json(await cards.answerPlan(userId(req), placeOf(req.params), answer));
  });

  router.post(`${card}/memory/answer`, async (req, res) => {
    const answer = parse(memorySchema, req.body);
    res.json(await cards.answerMemory(userId(req), placeOf(req.params), answer));
  });

  return router;
}

const placeOf = (params: {
  id: string;
  messageId: string;
  toolId: string;
}): CardPlace => ({
  conversationId: params.id,
  messageId: params.messageId,
  toolId: Number(params.toolId),
});

/** Always from the checked token, never from anything else in the request. */
function userId(req: Request): string {
  if (!req.user) throw new AppError(401, 'NOT_LOGGED_IN', 'Please log in to continue.');
  return req.user.id;
}
