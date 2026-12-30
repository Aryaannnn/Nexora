import type { DependencyCheck } from '@assistant/contracts';
import { RefreshCw } from 'lucide-react';
import { Button } from '../../components/controls';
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
  'embedding-model': {
    label: 'Embedding model',
    purpose: 'Finds text in your documents by meaning',
    problem: 'is not downloaded',
    fix: 'Run: ollama pull embeddinggemma. If your .env file names another model in OLLAMA_EMBEDDING_MODEL, use that name.',
  },
  redis: {
    label: 'Redis',
    purpose: 'Keeps the list of waiting jobs, only as IDs',
    problem: 'is not responding',
    fix: 'Start it with: docker compose up redis --wait. Chat, your files and searching in finished files still work. New files wait, and nothing gets lost.',
  },
  worker: {
    label: 'Worker',
    purpose: 'Reads and prepares your documents, one at a time',
    problem: 'is not working',
    fix: 'Start it with: docker compose up worker --wait. Everything else still works. New files wait, and nothing gets lost.',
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
    <section className="mx-auto w-full max-w-2xl px-4 py-7 sm:px-8 sm:py-12">
      <div aria-live="polite">
        <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
          {isPending ? 'Checking the system' : headline(checks)}
        </h1>
        {checks
          .filter((check) => check.status === 'down')
          .map((check) => (
            <p key={check.name} className="mt-3 max-w-prose text-soft">
              {SERVICES[check.name]?.fix}
            </p>
          ))}
      </div>

      <ul className="glass mt-7 divide-y divide-line overflow-hidden rounded-2xl">
        {isPending
          ? Object.keys(SERVICES).map((name) => <LoadingRow key={name} />)
          : checks.map((check) => <ServiceRow key={check.name} check={check} />)}
      </ul>

      <div className="mt-5 flex min-h-9 items-center justify-between gap-4 text-sm text-soft">
        <span>
          {data &&
            !error &&
            `Checked at ${new Date(data.checkedAt).toLocaleTimeString()}`}
        </span>
        <Button icon={RefreshCw} onClick={() => void refetch()} disabled={isFetching}>
          Check again
        </Button>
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
  if (name.endsWith('-model')) return status === 'up' ? 'Ready' : 'Missing';
  return status === 'up' ? 'Running' : 'Down';
}

function describeWaiting(jobs: number): string {
  if (jobs === 0) return 'No jobs are waiting';
  return jobs === 1 ? '1 job is waiting' : `${jobs} jobs are waiting`;
}

function ServiceRow({ check }: { check: DependencyCheck }) {
  const isUp = check.status === 'up';
  return (
    <li className="flex items-center justify-between gap-4 px-5 py-4">
      <div>
        <p className="font-medium">{labelFor(check.name)}</p>
        <p className="text-sm text-soft">{SERVICES[check.name]?.purpose}</p>
        {typeof check.waiting === 'number' && (
          <p className="text-sm text-soft">{describeWaiting(check.waiting)}</p>
        )}
      </div>
      <div className="shrink-0 text-right">
        {/* The word carries the meaning, so nobody has to rely on the colour. */}
        <p className={`font-medium ${isUp ? 'text-good' : 'text-bad'}`}>
          {stateWord(check)}
        </p>
        {isUp && check.name !== 'api' && (
          <p className="text-sm text-soft tabular-nums">{check.latencyMs} ms</p>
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
