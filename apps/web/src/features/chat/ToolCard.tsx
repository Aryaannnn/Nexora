import type { ToolUse } from '@assistant/contracts';
import {
  Calculator,
  CircleCheck,
  Clock,
  CloudSun,
  CalendarDays,
  ListPlus,
  ListTodo,
  Mail,
  Scissors,
  type LucideIcon,
} from 'lucide-react';
import { Link } from 'react-router';
import { LINK } from '../../components/controls';
import { filterFor, toDay, writeDay } from '../tasks/days';
import { PRIORITIES } from '../tasks/priorities';
import { EmailCard } from './EmailCard';
import { PlanCard } from './PlanCard';
import type { CardPlace } from './use-cards';

const TOOLS: Record<ToolUse['name'], { title: string; icon: LucideIcon }> = {
  calculate: { title: 'Calculator', icon: Calculator },
  current_time: { title: 'Date and time', icon: Clock },
  weather: { title: 'Weather', icon: CloudSun },
  list_tasks: { title: 'Your tasks', icon: ListTodo },
  add_task: { title: 'Add a task', icon: ListPlus },
  complete_task: { title: 'Complete a task', icon: CircleCheck },
  draft_email: { title: 'Email draft', icon: Mail },
  make_study_plan: { title: 'Study plan', icon: CalendarDays },
  unfinished: { title: 'Not finished', icon: Scissors },
};
const STATUS: Record<ToolUse['status'], { text: string; colour: string }> = {
  running: { text: 'Running…', colour: 'text-cyan' },
  done: { text: 'Done', colour: 'text-good' },
  failed: { text: 'Failed', colour: 'text-bad' },
};
type Change = NonNullable<ToolUse['change']>;
const CHANGES: Record<Change['kind'], { text: string; colour: string }> = {
  added: { text: 'Added', colour: 'text-good' },
  'already-added': { text: 'Already added', colour: 'text-soft' },
  updated: { text: 'Updated', colour: 'text-good' },
  completed: { text: 'Completed', colour: 'text-good' },
  'already-completed': { text: 'Already completed', colour: 'text-soft' },
};
const NO_CHANGE = { text: 'Nothing changed', colour: 'text-warn' };
const READ = { text: 'Read', colour: 'text-good' }; // "Done" could mean the tasks.

/** Shows that Nexora used a tool, what the tool was given, and how it went. */
export function ToolCard({ tool, place }: { tool: ToolUse; place?: CardPlace }) {
  const { name, input, status, change, email, plan } = tool;
  if (email) return <EmailCard email={email} place={place} />;
  if (plan) return <PlanCard plan={plan} place={place} />;

  const { title, icon: Icon } = TOOLS[name];
  const isChanging = name === 'add_task' || name === 'complete_task';
  const noChange = isChanging ? NO_CHANGE : name === 'list_tasks' ? READ : undefined;
  const result = change
    ? CHANGES[change.kind]
    : ((status === 'done' ? noChange : undefined) ?? STATUS[status]);

  return (
    <div className="w-fit max-w-full rounded-2xl border border-line bg-white/4 px-4 py-2.5 text-sm">
      <div className="flex items-center gap-3">
        <Icon
          className={`size-4 shrink-0 ${result.colour} ${status === 'running' ? 'motion-safe:animate-pulse' : ''}`}
          aria-hidden="true"
        />
        {/* Plain text, because the model chose these words. */}
        {change ? (
          <span className="min-w-0 font-medium [overflow-wrap:anywhere]">
            {change.task.title}
          </span>
        ) : (
          <>
            <span className="shrink-0 font-medium">{title}</span>
            <span className="min-w-0 truncate text-soft" title={input}>
              {input}
            </span>
          </>
        )}
        <span role="status" className={`ml-auto shrink-0 ${result.colour}`}>
          {result.text}
        </span>
      </div>
      {change && (
        <p className="mt-0.5 pl-7 text-soft">
          {change.task.due ? writeDay(change.task.due) : 'No date'},{' '}
          {PRIORITIES[change.task.priority].toLowerCase()} priority
        </p>
      )}
      {(isChanging || name === 'list_tasks') && status !== 'running' && (
        <Link
          to={`/tasks?show=${change ? placeOf(change) : 'today'}`}
          className={`mt-1 ml-7 inline-block ${LINK} underline`}
        >
          Open Tasks
        </Link>
      )}
      {name === 'unfinished' && (
        <p className="mt-0.5 pl-7 text-soft">
          This got too long and was cut off. Ask for a shorter one.
        </p>
      )}
      {name === 'weather' && (
        <a
          href="https://open-meteo.com/"
          target="_blank"
          rel="noopener noreferrer"
          className={`mt-1 inline-block ${LINK} underline`}
        >
          Weather data by Open-Meteo
        </a>
      )}
    </div>
  );
}

/** The part of the Tasks page where the task was put. */
const placeOf = ({ kind, task }: Change) =>
  filterFor({ due: task.due, isDone: kind.endsWith('completed') }, toDay(new Date()));
