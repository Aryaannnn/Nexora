import type { HealthReport } from '@assistant/contracts';
import { z } from 'zod';
import type { Dependency } from '../modules/health/health.service.js';

// Types disappear when the program runs, so data from another service is checked
// here. `satisfies` makes TypeScript complain if this stops matching the contract.
const reportSchema = z.object({
  service: z.string(),
  status: z.enum(['ok', 'degraded']),
  checkedAt: z.string(),
  checks: z.array(
    z.object({
      name: z.string(),
      status: z.enum(['up', 'down']),
      latencyMs: z.number().int().nonnegative(),
    }),
  ),
}) satisfies z.ZodType<HealthReport>;

export function createAiService(baseUrl: string) {
  const dependency: Dependency = {
    name: 'ai-service',
    ping: async (signal) => {
      const response = await fetch(new URL('/internal/status', baseUrl), { signal });
      if (!response.ok) {
        await response.body?.cancel(); // Free the connection.
        throw new Error(`AI service answered ${response.status}`);
      }
      return reportSchema.parse(await response.json()).checks;
    },
  };

  return { dependency };
}
