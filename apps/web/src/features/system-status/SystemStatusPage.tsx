import type { DependencyCheck } from '@assistant/contracts';
import { useSystemStatus } from './use-system-status';

interface ServiceInfo {
  label: string;
  purpose: string;
  /** Completes the sentence "<label> ...". */
  problem: string;
  /** What the person can do about it. */
  fix: string;
}

const SERVICES: Record<string, ServiceInfo> = {
  api: {
    label: 'Node.js API',
    purpose: 'Handles accounts, data and permissions',
    problem: 'is not responding',
    fix: 'Check that it is running, then look at its log: docker compose logs api',
  },
  mongodb: {
    label: 'MongoDB',
    purpose: 'Stores conversations, documents and memories',
    problem: 'is not responding',
    fix: 'Start it with: docker compose up mongodb --wait',
  },
  'ai-service': {
    label: 'AI service',
    purpose: 'Runs prompts, tools and retrieval',
    problem: 'is not responding',
    fix: 'Check that it is running, then look at its log: docker compose logs ai',
  },
  ollama: {
    label: 'Ollama',
    purpose: 'Runs AI models on this computer',
    problem: 'is not responding',
    fix: 'Open the Ollama app on this computer.',
  },
  'chat-model': {
    label: 'Chat model',
    purpose: 'Writes the answers',
    problem: 'is not downloaded',
    fix: 'Run "ollama pull" with the model name from OLLAMA_CHAT_MODEL in your .env file.',
  },
};

export function SystemStatusPage() {
  const { data, error, isPending, isFetching, refetch } = useSystemStatus();

  // Check the error first. After a failed refresh, `data` still holds the last good
  // answer, and showing it would claim that everything is fine.
  const checks: DependencyCheck[] = error
    ? [{ name: 'api', status: 'down', latencyMs: 0 }]
    : data
      ? [{ name: 'api', status: 'up', latencyMs: 0 }, ...data.checks]
      : [];

  return (
    <section className="mx-auto w-full max-w-2xl px-5 py-12 sm:py-20">
      <div aria-live="polite">
        <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
          {isPending ? 'Checking the system' : headline(checks)}
        </h1>
        {checks
          .filter((check) => check.status === 'down')
          .map((check) => (
            <p key={check.name} className="mt-3 max-w-prose text-muted">
              {SERVICES[check.name]?.fix}
            </p>
          ))}
      </div>

      <ul className="mt-10 divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel">
        {isPending
          ? Object.keys(SERVICES).map((name) => <LoadingRow key={name} />)
          : checks.map((check) => <ServiceRow key={check.name} check={check} />)}
      </ul>

      <div className="mt-5 flex min-h-9 items-center justify-between gap-4 text-sm text-muted">
        <span>
          {data &&
            !error &&
            `Checked at ${new Date(data.checkedAt).toLocaleTimeString()}`}
        </span>
        <button
          type="button"
          onClick={() => void refetch()}
          disabled={isFetching}
          className="cursor-pointer rounded-lg px-3 py-2 font-medium text-accent transition-colors hover:bg-accent/10 disabled:cursor-default disabled:opacity-60"
        >
          Check again
        </button>
      </div>
    </section>
  );
}

function headline(checks: DependencyCheck[]): string {
  const down = checks.filter((check) => check.status === 'down');
  if (down.length === 0) return 'Everything is running';
  if (down.length > 1) return `${down.length} things need attention`;
  const { name } = down[0]!;
  return `${labelFor(name)} ${SERVICES[name]?.problem ?? 'is not responding'}`;
}

const labelFor = (name: string) => SERVICES[name]?.label ?? name;

/** A model is a file, so it is "ready" or "missing" rather than running or down. */
function stateWord({ name, status }: DependencyCheck): string {
  if (name === 'chat-model') return status === 'up' ? 'Ready' : 'Missing';
  return status === 'up' ? 'Running' : 'Down';
}

function ServiceRow({ check }: { check: DependencyCheck }) {
  const isUp = check.status === 'up';
  return (
    <li className="flex items-center justify-between gap-4 px-5 py-4">
      <div>
        <p className="font-medium">{labelFor(check.name)}</p>
        <p className="text-sm text-muted">{SERVICES[check.name]?.purpose}</p>
      </div>
      <div className="shrink-0 text-right">
        {/* The word carries the meaning, so nobody has to rely on the colour. */}
        <p className={`font-medium ${isUp ? 'text-good' : 'text-bad'}`}>
          {stateWord(check)}
        </p>
        {isUp && check.name !== 'api' && (
          <p className="text-sm text-muted tabular-nums">{check.latencyMs} ms</p>
        )}
      </div>
    </li>
  );
}

function LoadingRow() {
  return (
    <li className="px-5 py-4" aria-hidden="true">
      <div className="h-11 rounded-md bg-line/60 motion-safe:animate-pulse" />
    </li>
  );
}
