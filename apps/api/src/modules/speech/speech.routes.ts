import { Router, type Request } from 'express';
import { z } from 'zod';
import { requireUser } from '../../middleware/require-user.js';
import { AppError } from '../../shared/app-error.js';
import { letRunOut } from '../../shared/let-run-out.js';
import { parse } from '../../shared/parse.js';
import type { AuthService } from '../auth/auth.service.js';
import { MAX_BYTES, notARecording, tooLong } from './recording.js';
import type { SpeechService } from './speech.service.js';

// A phone may have a slow connection, but nobody may keep one open for ever.
const RECEIVE_MS = 60_000;

const query = z.object({
  language: z.enum(['auto', 'en', 'hi'], 'Choose English, Hindi or automatic.'),
});

const readyQuery = z.object({ step: z.enum(['new-chat', 'listening', 'closed']) });

/** /api/v1/speech: speech in, text out. Nothing in between is saved or logged. */
export function speechRoutes(auth: AuthService, speech: SpeechService): Router {
  const router = Router();

  router.post('/', requireUser(auth), async (req, res) => {
    res.setHeader('cache-control', 'no-store');
    if (!req.user) throw new AppError(401, 'NOT_LOGGED_IN', 'Please log in to continue.');

    // Cancel closes the request, and that ends the work in the AI service too.
    const cancelled = new AbortController();
    res.on('close', () => cancelled.abort());
    try {
      const { language } = parse(query, req.query);
      if (req.headers['content-type'] !== 'audio/wav') throw notARecording();
      if (Number(req.headers['content-length'] ?? 0) > MAX_BYTES) throw tooLong();
      const options = { requestId: req.requestId, stopped: cancelled.signal };
      const receive = () => receiveAll(req);
      res.json(await speech.transcribe(req.user.id, receive, language, options));
    } catch (error) {
      // Nobody is waiting any more, so this is not a failure.
      if (cancelled.signal.aborted) return;
      await letRunOut(req);
      throw error;
    }
  });

  // Only says that models should be loaded or may go. It carries nothing about anybody.
  router.put('/ready', requireUser(auth), async (req, res) => {
    const { step } = parse(readyQuery, req.query);
    await speech.prepare(step);
    res.status(204).end();
  });

  return router;
}

/** Into memory, and never more than one recording can have. */
async function receiveAll(req: Request): Promise<Buffer> {
  const pieces: Buffer[] = [];
  let size = 0;
  const timer = setTimeout(() => req.destroy(), RECEIVE_MS);
  try {
    // Without this, leaving the loop would close the connection before our answer.
    for await (const piece of req.iterator({ destroyOnReturn: false })) {
      size += (piece as Buffer).length;
      if (size > MAX_BYTES) throw tooLong();
      pieces.push(piece as Buffer);
    }
  } finally {
    clearTimeout(timer);
  }
  return Buffer.concat(pieces);
}
