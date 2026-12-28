import { Router } from 'express';
import { checkHealth, type Dependency } from './health.service.js';

/**
 * Health checks for machines: Docker, and later the load balancer.
 *
 * /health/live  "Is the process running?"        If not, restart it.
 * /health/ready "Can it serve requests now?"     If not, send traffic elsewhere.
 *
 * `required` holds only what this API cannot work without. The AI service is not
 * included: if it fails, login and history should keep working.
 */
export function healthRoutes(required: Dependency[]): Router {
  const router = Router();

  router.get('/live', (_req, res) => {
    res.json({ status: 'ok' });
  });

  router.get('/ready', async (req, res) => {
    const report = await checkHealth(required, req.log);
    res.status(report.status === 'ok' ? 200 : 503).json(report);
  });

  return router;
}

/**
 * System status for people. It covers every dependency and always answers 200:
 * the status request itself worked, even when the news is bad.
 */
export function statusRoutes(all: Dependency[]): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    res.setHeader('cache-control', 'no-store');
    res.json(await checkHealth(all, req.log));
  });

  return router;
}
