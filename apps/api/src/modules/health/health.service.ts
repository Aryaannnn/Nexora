import type { DependencyCheck, HealthReport } from '@assistant/contracts';
import type { Logger } from '../../shared/logger.js';

/**
 * Something we depend on. `ping` resolves if it works and rejects if it does not.
 *
 * It may also return checks of things further away. We cannot reach Ollama from
 * here, for example, but the AI service can check it and tell us.
 */
export interface Dependency {
  name: string;
  ping: (signal: AbortSignal) => Promise<DependencyCheck[] | undefined>;
}

const DEFAULT_TIMEOUT_MS = 2000;

/** Checks every dependency at the same time and combines the results. */
export async function checkHealth(
  dependencies: Dependency[],
  log: Logger,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<HealthReport> {
  const results = await Promise.all(
    dependencies.map((dependency) => checkOne(dependency, log, timeoutMs)),
  );
  const checks = results.flat(); // Each result is a list; join them into one.

  return {
    service: 'api',
    status: checks.every((check) => check.status === 'up') ? 'ok' : 'degraded',
    checkedAt: new Date().toISOString(),
    checks,
  };
}

async function checkOne(
  { name, ping }: Dependency,
  log: Logger,
  timeoutMs: number,
): Promise<DependencyCheck[]> {
  const startedAt = performance.now();
  const latencyMs = () => Math.round(performance.now() - startedAt);

  try {
    const furtherChecks = await withTimeout(ping, timeoutMs);
    return [{ name, status: 'up', latencyMs: latencyMs() }, ...(furtherChecks ?? [])];
  } catch (error) {
    // The reason goes to the log only. It can contain hostnames.
    log.warn({ err: error, dependency: name }, 'dependency check failed');
    return [{ name, status: 'down', latencyMs: latencyMs() }];
  }
}

/**
 * Stops waiting after `timeoutMs`, even if `ping` ignores the signal.
 * A frozen dependency must not freeze the health check too.
 */
async function withTimeout(ping: Dependency['ping'], timeoutMs: number) {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;

  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`No answer within ${timeoutMs} ms`));
      controller.abort();
    }, timeoutMs);
  });

  try {
    return await Promise.race([ping(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
