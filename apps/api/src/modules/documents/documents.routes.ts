import type { SearchDocuments } from '@assistant/contracts';
import { Router, type Request } from 'express';
import { once } from 'node:events';
import { z } from 'zod';
import { requireUser } from '../../middleware/require-user.js';
import { AppError } from '../../shared/app-error.js';
import { parse } from '../../shared/parse.js';
import type { AuthService } from '../auth/auth.service.js';
import type { DocumentsService } from './documents.service.js';

const RUN_OUT_MS = 10_000;

const textQuery = z.object({
  first: z.coerce.number('Choose a page.').int().min(1).max(1_000_000).default(1),
});

const searchBody = z.strictObject({
  question: z.string('Write what you are looking for.').trim().min(1).max(300),
}) satisfies z.ZodType<SearchDocuments>;

/** /api/v1/documents: a person's own files, and nobody else's. */
export function documentRoutes(auth: AuthService, documents: DocumentsService): Router {
  const router = Router();

  router.use(requireUser(auth), (_req, res, next) => {
    res.setHeader('cache-control', 'no-store'); // Documents are private.
    next();
  });

  router.get('/', async (req, res) => {
    res.json(await documents.list(userId(req)));
  });

  // The body is the file itself. Its name is in a header, not in the address, because
  // addresses end up in logs.
  router.post('/', async (req, res) => {
    try {
      const upload = {
        name: nameOf(req),
        declaredSize: Number(req.headers['content-length'] ?? 0),
        content: req,
      };
      res.status(201).json(await documents.upload(userId(req), upload));
    } catch (error) {
      if (req.destroyed && !req.complete) {
        throw new AppError(400, 'UPLOAD_STOPPED', 'The upload was stopped.');
      }
      await letRunOut(req);
      throw error;
    }
  });

  // The question is in the body, not in the address, because addresses end up in logs.
  router.post('/search', async (req, res) => {
    const { question } = parse(searchBody, req.body);
    res.json(await documents.search(userId(req), question));
  });

  router.get('/progress', async (req, res) => {
    res.json(await documents.progress(userId(req)));
  });

  router.get('/:id', async (req, res) => {
    res.json(await documents.find(userId(req), req.params.id));
  });

  router.get('/:id/text', async (req, res) => {
    const { first } = parse(textQuery, req.query);
    res.json(await documents.text(userId(req), req.params.id, first));
  });

  router.delete('/:id', async (req, res) => {
    await documents.delete(userId(req), req.params.id);
    res.status(204).end();
  });

  return router;
}

/**
 * Lets the rest of a refused file run into nothing. Otherwise the browser is still sending
 * when the answer comes, and shows a network error instead of the reason.
 */
async function letRunOut(req: Request): Promise<void> {
  if (req.complete) return;
  req.resume();
  const signal = AbortSignal.timeout(RUN_OUT_MS);
  await once(req, 'end', { signal }).catch(() => {});
}

/** Headers can hold only simple letters, so the browser encodes the name. */
function nameOf(req: Request): string {
  try {
    return decodeURIComponent(req.get('x-file-name') ?? '');
  } catch {
    throw new AppError(400, 'INVALID_INPUT', 'The name of the file is not valid.');
  }
}

/** Always from the checked token, never from anything else in the request. */
function userId(req: Request): string {
  if (!req.user) throw new AppError(401, 'NOT_LOGGED_IN', 'Please log in to continue.');
  return req.user.id;
}
