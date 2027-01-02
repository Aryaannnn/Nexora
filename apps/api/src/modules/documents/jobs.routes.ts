import type { ClaimJob, ReadResult, ReportJob } from '@assistant/contracts';
import { Router } from 'express';
import { z } from 'zod';
import { onlyOurServices } from '../../middleware/only-our-services.js';
import { parse } from '../../shared/parse.js';
import type { DocumentJobs } from './document-jobs.js';

const model = z.string().min(1).max(200);
const count = z.number().int().nonnegative();
const claimSchema = z.strictObject({ model }) satisfies z.ZodType<ClaimJob>;
const resultSchema = z.strictObject({
  problem: z
    .enum([
      ...(['scanned', 'locked', 'damaged', 'empty'] as const),
      ...(['too-many-pages', 'too-much-text', 'too-hard'] as const),
    ])
    .nullable(),
  ...{ pageCount: count, emptyPages: count },
}) satisfies z.ZodType<ReadResult>;
const reportSchema = z
  .strictObject({
    token: z.uuid(),
    state: z.enum(['working', 'read', 'prepared', 'paused', 'failed', 'away']),
    hasProgress: z.boolean(),
    model,
    result: resultSchema.nullable(),
  })
  .refine(({ state, result }) => (state === 'read') === (result !== null), {
    error: 'Only a file that was read has a result.',
  }) satisfies z.ZodType<ReportJob>;
const idSchema = z.uuid();

/**
 * /internal/jobs: for the worker. It knows the secret that our own services share, and
 * a document only by its ID. The web server passes on only /api, so browsers do not get
 * here.
 */
export function jobRoutes(
  jobs: Pick<DocumentJobs, 'claim' | 'report'>,
  secret: string,
): Router {
  const router = Router();
  router.use(onlyOurServices(secret));

  router.post('/:id/claim', async (req, res) => {
    const id = parse(idSchema, req.params.id);
    const job = await jobs.claim(id, parse(claimSchema, req.body));
    if (job) res.json(job);
    else res.status(204).end();
  });

  router.post('/:id/report', async (req, res) => {
    const id = parse(idSchema, req.params.id);
    res.json(await jobs.report(id, parse(reportSchema, req.body)));
  });

  return router;
}
