import type { ListenEvent } from '@assistant/contracts';
import { Router } from 'express';
import { requireUser } from '../../middleware/require-user.js';
import { AppError, toAppError } from '../../shared/app-error.js';
import { createEventStream } from '../../shared/event-stream.js';
import type { AuthService } from '../auth/auth.service.js';
import type { VoiceService } from './voice.service.js';

/** Reads a person's own answers aloud. The text comes from the database, not from them. */
export function voiceRoutes(auth: AuthService, voice: VoiceService): Router {
  const router = Router();

  router.use('/:id/messages/:messageId/listen', requireUser(auth));

  router.post('/:id/messages/:messageId/listen', async (req, res) => {
    res.setHeader('cache-control', 'no-store');
    if (!req.user) throw new AppError(401, 'NOT_LOGGED_IN', 'Please log in to continue.');
    // Unlike an answer, this is of no use without a listener. So Stop ends the work.
    const gone = new AbortController();
    res.on('close', () => gone.abort());

    const events = createEventStream<ListenEvent>(res);
    const { id, messageId } = req.params;
    try {
      await voice.read(req.user.id, { conversationId: id, messageId }, events.send, {
        requestId: req.requestId,
        stopped: gone.signal,
      });
    } catch (error) {
      if (gone.signal.aborted) return; // Nobody listens any more, so it is no failure.
      if (!events.hasStarted()) throw error;
      const { statusCode, code, message } = toAppError(error);
      if (statusCode >= 500) req.log.error({ err: error }, 'reading aloud failed');
      events.send({ type: 'failed', code, message });
    }
    events.close();
  });

  return router;
}
