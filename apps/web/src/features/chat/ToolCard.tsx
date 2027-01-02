import type { ToolSearch, ToolUse } from '@assistant/contracts';
import {
  Bell,
  BellPlus,
  Bookmark,
  Calculator,
  CircleCheck,
  Clock,
  CloudSun,
  CalendarDays,
  FileSearch,
  ListPlus,
  ListTodo,
  Mail,
  Scissors,
  type LucideIcon,
} from 'lucide-react';
import { Link } from 'react-router';
import { LINK } from '../../components/controls';
import { ProblemHelp } from '../documents/DocumentSearch';
import { filterFor, toDay, writeDay } from '../tasks/days';
import { describeReminder } from '../reminders/words';
import { PRIORITIES } from '../tasks/priorities';
import { EmailCard } from './EmailCard';
import { MemoryCard, MemoryPageLink } from './MemoryCard';
import { PlanCard } from './PlanCard';
import type { CardPlace } from './use-cards';

const TOOLS: Record<ToolUse['name'], { title: string; icon: LucideIcon }> = {
  calculate: { title: 'Calculator', icon: Calculator },
  current_time: { title: 'Date and time', icon: Clock },
  weather: { title: 'Weather', icon: CloudSun },
  list_tasks: { title: 'Your tasks', icon: ListTodo },
  add_task: { title: 'Add a task', icon: ListPlus },
  complete_task: { title: 'Complete a task', icon: CircleCheck },
  set_reminder: { title: 'Set a reminder', icon: BellPlus },
  draft_email: { title: 'Email draft', icon: Mail },
  make_study_plan: { title: 'Study plan', icon: CalendarDays },
  search_documents: { title: 'Your documents', icon: FileSearch },
  suggest_memory: { title: 'Memory', icon: Bookmark },
  memory_page: { title: 'Memory', icon: Bookmark },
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
  'reminder-set': { text: 'Reminder set', colour: 'text-good' },
  'reminder-changed': { text: 'Reminder changed', colour: 'text-good' },
  'reminder-already-set': { text: 'Already set', colour: 'text-soft' },
};
const CHANGING: ToolUse['name'][] = ['add_task', 'complete_task', 'set_reminder'];
const NO_CHANGE = { text: 'Nothing changed', colour: 'text-warn' };
const READ = { text: 'Read', colour: 'text-good' }; // "Done" could mean the tasks.

/** Shows that Nexora used a tool, what the tool was given, and how it went. */
export function ToolCard({ tool, place }: { tool: ToolUse; place?: CardPlace }) {
  const { name, input, status, change, email, plan, search, memory } = tool;
  if (email) return <EmailCard email={email} place={place} />;
  if (memory) return <MemoryCard card={memory} place={place} />;
  if (name === 'memory_page') return <MemoryPageLink />;
  if (plan) return <PlanCard plan={plan} place={place} />;

  const { title, icon: Icon } = TOOLS[name];
  const isChanging = CHANGING.includes(name);
  const noChange = isChanging ? NO_CHANGE : name === 'list_tasks' ? READ : undefined;
  const result = change
    ? CHANGES[change.kind]
    : search
      ? describeSearch(search)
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
      {change?.task.reminder && (
        <p className="mt-0.5 flex items-start gap-1.5 pl-7">
          <Bell className="mt-0.5 size-4 shrink-0 text-cyan" aria-hidden="true" />
          {/* The date itself: an old card must not say "tomorrow". */}
          {describeReminder(change.task.reminder, '')}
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
      {search && <SearchNotes search={search} />}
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

const describeSearch = ({ places }: ToolSearch) =>
  places > 0
    ? {
        text: places === 1 ? 'Read 1 place' : `Read ${places} places`,
        colour: 'text-good',
      }
    : { text: 'Nothing fits', colour: 'text-warn' };

/** Why a search may have missed something, and what the person can do. */
function SearchNotes({ search }: { search: ToolSearch }) {
  const { files, problem, model, unfinished } = search;
  return (
    <div className="pl-7">
      {files === 0 && (
        <p className="mt-1 text-soft">
          You have no files yet.{' '}
          <Link to="/documents" className={`${LINK} underline`}>
            Open Documents
          </Link>
        </p>
      )}
      {unfinished && (
        <p className="mt-1 text-warn">
          {unfinished.files === 1
            ? '1 file is still being prepared'
            : `${unfinished.files} files are still being prepared`}
          {unfinished.total === null ? '' : `: ${unfinished.done} of ${unfinished.total}`}
          . Something may be missing here. Ask again when it is ready.
        </p>
      )}
      {problem && (
        <p className="mt-1 text-warn">
          Searched by words only. <ProblemHelp problem={problem} model={model} />
        </p>
      )}
    </div>
  );
}

/** The part of the Tasks page where the task was put. */
const placeOf = ({ kind, task }: Change) =>
  filterFor({ due: task.due, isDone: kind.endsWith('completed') }, toDay(new Date()));
