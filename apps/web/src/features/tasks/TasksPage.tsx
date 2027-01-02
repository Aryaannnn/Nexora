import type { Task } from '@assistant/contracts';
import { Bell, Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Button, Choice, IconButton } from '../../components/controls';
import { Dialog } from '../../components/Dialog';
import { messageFor } from '../../shared/http';
import { describeMoment, describeRepeat } from '../reminders/words';
import { describeDue, filterFor, useToday, type Filter } from './days';
import { PRIORITIES } from './priorities';
import { TaskForm } from './TaskForm';
import { useDeleteTask, useSaveTask, useTasks } from './use-tasks';

const NOTHING: Record<Filter, string> = {
  today: 'Nothing is due today. Enjoy the quiet.',
  upcoming: 'Nothing is planned after today.',
  done: 'Tasks that you complete appear here.',
};
const TINTS: Record<Task['priority'], string> = {
  high: 'border-bad/40 text-bad',
  medium: 'border-warn/40 text-warn',
  low: 'border-line-bright text-soft',
};

type OpenDialog = { kind: 'add' } | { kind: 'edit' | 'delete'; task: Task };

export function TasksPage() {
  const today = useToday();
  const { data: tasks, error, isPending, refetch } = useTasks();
  const [dialog, setDialog] = useState<OpenDialog>();
  // In the address, so that a card in a chat can link to the right place.
  const [address, setAddress] = useSearchParams();
  const asked = address.get('show');
  const filter: Filter = asked === 'upcoming' || asked === 'done' ? asked : 'today';
  const show = (next: Filter) => setAddress({ show: next }, { replace: true });

  const groups: Record<Filter, Task[]> = { today: [], upcoming: [], done: [] };
  tasks?.forEach((task) => groups[filterFor(task, today)].push(task));
  const close = () => setDialog(undefined);

  function showSaved(task: Task) {
    close();
    show(filterFor(task, today)); // A new date may have moved it.
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-7 sm:px-8 sm:py-10">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div>
          <h1 className="text-[1.9rem] leading-tight font-semibold tracking-tight">
            Tasks
          </h1>
          <p className="mt-1.5 text-soft">
            Add them here, or ask Nexora in a chat to add one, complete one or remind you.
          </p>
        </div>
        <Button kind="primary" icon={Plus} onClick={() => setDialog({ kind: 'add' })}>
          Add task
        </Button>
      </header>

      <div className="mt-7">
        <Choice
          label="Show"
          options={{
            today: withCount('Today', groups.today),
            upcoming: withCount('Upcoming', groups.upcoming),
            done: 'Done',
          }}
          value={filter}
          onChange={show}
        />
      </div>

      {error && (
        <div role="alert" className="mt-6">
          <p className="text-bad">{messageFor(error)}</p>
          <Button className="mt-3" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      )}
      {isPending && <p className="py-8 text-soft">Loading your tasks…</p>}
      {tasks && groups[filter].length === 0 && (
        <p className="py-8 text-soft">{NOTHING[filter]}</p>
      )}
      <ul className="mt-4">
        {groups[filter].map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            today={today}
            onEdit={() => setDialog({ kind: 'edit', task })}
            onDelete={() => setDialog({ kind: 'delete', task })}
          />
        ))}
      </ul>

      {dialog?.kind === 'add' && (
        <Dialog title="Add task" onClose={close}>
          <TaskForm today={today} onSaved={showSaved} />
        </Dialog>
      )}
      {dialog?.kind === 'edit' && (
        <Dialog title="Edit task" onClose={close}>
          <TaskForm task={dialog.task} today={today} onSaved={showSaved} />
        </Dialog>
      )}
      {dialog?.kind === 'delete' && <DeleteDialog task={dialog.task} onClose={close} />}
    </div>
  );
}

const withCount = (label: string, { length }: Task[]) =>
  length > 0 ? `${label} (${length})` : label;

function TaskRow(props: {
  task: Task;
  today: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { id, title, due, priority, isDone, reminder, remindsAt } = props.task;
  const save = useSaveTask();
  const isLate = !isDone && due !== null && due < props.today;

  return (
    <li className="border-b border-line py-2.5">
      <div className="flex items-center gap-2">
        <button
          type="button"
          role="checkbox"
          aria-checked={isDone}
          aria-label={title}
          disabled={save.isPending}
          onClick={() => save.mutate({ id, isDone: !isDone })}
          className="group flex size-10 shrink-0 items-center justify-center disabled:opacity-50"
        >
          <span
            className={`flex size-6 items-center justify-center rounded-full border transition-colors ${
              isDone
                ? 'border-good bg-good text-void'
                : 'border-line-bright group-hover:border-cyan'
            }`}
          >
            {isDone && <Check className="size-4" strokeWidth={3} aria-hidden="true" />}
          </span>
        </button>
        <div className="min-w-0 flex-1">
          <p
            className={`[overflow-wrap:anywhere] ${isDone ? 'text-soft line-through' : ''}`}
          >
            {title}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-sm text-soft">
            <span className={`rounded-md border px-1.5 leading-5 ${TINTS[priority]}`}>
              {PRIORITIES[priority]}
            </span>
            <span className={isLate ? 'text-bad' : ''}>
              {due ? describeDue(due, props.today) : 'No date'}
              {isLate && ' (late)'}
            </span>
            {reminder && remindsAt && (
              <span className="flex items-center gap-1">
                <Bell className="size-3.5" aria-hidden="true" />
                <span className="sr-only">Reminder: </span>
                {[
                  describeMoment(remindsAt, props.today),
                  describeRepeat(reminder.weekdays),
                ]
                  .filter(Boolean)
                  .join(', ')}
              </span>
            )}
          </p>
        </div>
        <IconButton
          icon={Pencil}
          size="small"
          label={`Edit ${title}`}
          onClick={props.onEdit}
        />
        <IconButton
          icon={Trash2}
          size="small"
          label={`Delete ${title}`}
          onClick={props.onDelete}
        />
      </div>
      {save.error && (
        <p role="alert" className="pl-12 text-sm text-bad">
          {messageFor(save.error)}
        </p>
      )}
    </li>
  );
}

function DeleteDialog({ task, onClose }: { task: Task; onClose: () => void }) {
  const remove = useDeleteTask();
  return (
    <Dialog title="Delete this task?" onClose={onClose}>
      <p className="[overflow-wrap:anywhere] text-soft">
        “{task.title}” will be gone. This cannot be undone.
      </p>
      {remove.error && (
        <p role="alert" className="mt-2 text-sm text-bad">
          {messageFor(remove.error)}
        </p>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button
          kind="danger"
          disabled={remove.isPending}
          onClick={() => remove.mutate(task.id, { onSuccess: onClose })}
        >
          Delete
        </Button>
      </div>
    </Dialog>
  );
}
