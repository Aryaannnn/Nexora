import type { AnswerEvent, SendMessage } from '@assistant/contracts';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { requireUser } from '../../middleware/require-user.js';
import { AppError, toAppError } from '../../shared/app-error.js';
import { createEventStream } from '../../shared/event-stream.js';
import { parse } from '../../shared/parse.js';
import type { AuthService } from '../auth/auth.service.js';
import type { ChatService } from './chat.service.js';

const NO_TITLE = 'Enter a title.';
const NO_MESSAGE = 'Write a message first.';
const NO_ID = 'The message needs an ID.';

const renameSchema = z.object(
  {
    title: z
      .string(NO_TITLE)
      .trim()
      .min(1, NO_TITLE)
      .max(80, 'Use a title with at most 80 characters.'),
  },
  NO_TITLE,
);

const sendSchema = z.object(
  {
    id: z.uuid(NO_ID).toLowerCase(),
    content: z
      .string(NO_MESSAGE)
      .trim()
      .min(1, NO_MESSAGE)
      .max(8000, 'Use a message with at most 8000 characters.'),
  },
  NO_MESSAGE,
) satisfies z.ZodType<SendMessage>;

/** /api/v1/conversations: a person's own chats, and nobody else's. */
export function chatRoutes(auth: AuthService, chat: ChatService): Router {
  const router = Router();

  router.use(requireUser(auth), (_req, res, next) => {
    res.setHeader('cache-control', 'no-store'); // Chats are private.
    next();
  });

  router.get('/', async (req, res) => {
    res.json(await chat.list(userId(req)));
  });

  router.post('/', async (req, res) => {
    res.status(201).json(await chat.create(userId(req)));
  });

  router.get('/:id', async (req, res) => {
    res.json(await chat.open(userId(req), req.params.id));
  });

  router.patch('/:id', async (req, res) => {
    const { title } = parse(renameSchema, req.body);
    res.json(await chat.rename(userId(req), req.params.id, title));
  });

  router.delete('/:id', async (req, res) => {
    await chat.delete(userId(req), req.params.id);
    res.status(204).end();
  });

  router.get('/:id/messages', async (req, res) => {
    res.json(await chat.messages(userId(req), req.params.id));
  });

  // If the browser goes away, this carries on and the answer is still saved.
  router.post('/:id/messages', async (req, res) => {
    const message = parse(sendSchema, req.body);
    const events = createEventStream<AnswerEvent>(res);
    try {
      await chat.send(userId(req), req.params.id, message, req.requestId, events.send);
    } catch (error) {
      if (!events.hasStarted()) throw error; // An ordinary error answer still works.
      const { statusCode, code, message: text } = toAppError(error);
      if (statusCode >= 500) req.log.error({ err: error }, 'answer failed');
      events.send({ type: 'failed', code, message: text });
    }
    events.close();
  });

  router.post('/:id/stop', async (req, res) => {
    await chat.stop(userId(req), req.params.id);
    res.status(204).end();
  });

  return router;
}

/** Always from the checked token, never from anything else in the request. */
function userId(req: Request): string {
  if (!req.user) throw new AppError(401, 'NOT_LOGGED_IN', 'Please log in to continue.');
  return req.user.id;
}
