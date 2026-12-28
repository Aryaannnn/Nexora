import {
  Check,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { Button, Choice, IconButton, Page } from '../../components/controls';
import { Dialog } from '../../components/Dialog';
import { dayFromNow, describeDay, fromDay } from '../../data/dates';
import { acceptSuggestion, deleteTask, saveTask, useApp } from '../../data/store';
import { PRIORITIES, type Priority, type Task } from '../../data/types';

const VIEWS = ['List', 'Week'] as const;
const TINTS: Record<Priority, string> = {
  High: 'border-bad/40 text-bad',
  Medium: 'border-warn/40 text-warn',
  Low: 'border-line-bright text-soft',
};

export function TasksPage() {
  const tasks = useApp((state) => state.tasks);
  const suggestions = useApp((state) => state.suggestions);
  const [view, setView] = useState<(typeof VIEWS)[number]>('List');
  const [editing, setEditing] = useState<Partial<Task>>();

  const byDue = [...tasks].sort((a, b) => a.due.localeCompare(b.due));
  const open = byDue.filter(({ done }) => !done);
  const finished = byDue.filter(({ done }) => done);

  return (
    <Page
      title="Tasks"
      intro={`${open.length} open, ${finished.length} finished.`}
      action={
        <div className="flex flex-wrap gap-3">
          <Choice label="View" options={VIEWS} value={view} onChange={setView} />
          <Button kind="primary" icon={Plus} onClick={() => setEditing({})}>
            Add task
          </Button>
        </div>
      }
    >
      {view === 'Week' ? (
        <Week tasks={byDue} onOpen={setEditing} onAdd={(due) => setEditing({ due })} />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_19rem]">
          <div>
            <TaskList title="Open" tasks={open} onEdit={setEditing} />
            {open.length === 0 && (
              <p className="py-8 text-soft">Everything is done. Enjoy the quiet.</p>
            )}
            {finished.length > 0 && (
              <div className="mt-8">
                <TaskList title="Finished" tasks={finished} onEdit={setEditing} />
              </div>
            )}
          </div>
          {suggestions.length > 0 && (
            <section
              aria-labelledby="ideas"
              className="h-fit rounded-2xl border border-violet/25 bg-linear-to-b from-violet/12 to-transparent p-5"
            >
              <h2 id="ideas" className="flex items-center gap-2 text-lg font-semibold">
                <Sparkles className="size-4.5 text-violet" />
                Suggested by Nexora
              </h2>
              <ul className="mt-3 divide-y divide-line">
                {suggestions.map((title) => (
                  <li key={title} className="flex items-center gap-3 py-3">
                    <span className="flex-1 leading-snug">{title}</span>
                    <IconButton
                      icon={Plus}
                      label={`Add task: ${title}`}
                      onClick={() => acceptSuggestion(title, dayFromNow(1))}
                      className="glass text-ink!"
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      <Dialog
        title={editing?.id ? 'Edit task' : 'Add task'}
        isOpen={editing !== undefined}
        onClose={() => setEditing(undefined)}
      >
        <TaskForm task={editing ?? {}} onDone={() => setEditing(undefined)} />
      </Dialog>
    </Page>
  );
}

function TaskList(props: { title: string; tasks: Task[]; onEdit: (task: Task) => void }) {
  return (
    <section aria-label={props.title}>
      <h2 className="text-lg font-semibold">{props.title}</h2>
      <ul className="mt-2">
        <AnimatePresence initial={false}>
          {props.tasks.map((task) => (
            <motion.li
              key={task.id}
              layout
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex items-center gap-2 border-b border-line py-2.5"
            >
              <button
                type="button"
                role="checkbox"
                aria-checked={task.done}
                aria-label={task.title}
                onClick={() => saveTask({ ...task, done: !task.done })}
                className="flex size-10 shrink-0 items-center justify-center"
              >
                <span
                  className={`flex size-6 items-center justify-center rounded-full border transition-colors ${
                    task.done
                      ? 'border-good bg-good text-void'
                      : 'border-line-bright hover:border-cyan'
                  }`}
                >
                  {task.done && <Check className="size-4" strokeWidth={3} />}
                </span>
              </button>
              <div className="min-w-0 flex-1">
                <p className={task.done ? 'text-soft line-through' : ''}>{task.title}</p>
                <p className="mt-0.5 flex items-center gap-2.5 text-sm text-soft">
                  <span
                    className={`rounded-md border px-1.5 leading-5 ${TINTS[task.priority]}`}
                  >
                    {task.priority}
                  </span>
                  <span
                    className={!task.done && task.due < dayFromNow(0) ? 'text-bad' : ''}
                  >
                    {describeDay(task.due)}
                  </span>
                </p>
              </div>
              <IconButton
                icon={Pencil}
                size="small"
                label={`Edit ${task.title}`}
                onClick={() => props.onEdit(task)}
              />
              <IconButton
                icon={Trash2}
                size="small"
                label={`Delete ${task.title}`}
                onClick={() => deleteTask(task.id)}
              />
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </section>
  );
}

function Week(props: {
  tasks: Task[];
  onOpen: (task: Task) => void;
  onAdd: (due: string) => void;
}) {
  const [week, setWeek] = useState(0);
  const sinceMonday = (new Date().getDay() + 6) % 7;
  const days = Array.from({ length: 7 }, (_, i) =>
    dayFromNow(i - sinceMonday + week * 7),
  );
  const month = fromDay(days[3]!).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });

  return (
    <section aria-label="Week">
      <div className="mb-3 flex items-center gap-1">
        <h2 className="flex-1 text-lg font-semibold">{month}</h2>
        {week !== 0 && <Button onClick={() => setWeek(0)}>This week</Button>}
        <IconButton
          icon={ChevronLeft}
          label="Previous week"
          onClick={() => setWeek(week - 1)}
        />
        <IconButton
          icon={ChevronRight}
          label="Next week"
          onClick={() => setWeek(week + 1)}
        />
      </div>
      <ol className="glass grid overflow-hidden rounded-2xl lg:grid-cols-7">
        {days.map((day) => {
          const date = fromDay(day);
          const isToday = day === dayFromNow(0);
          return (
            <li
              key={day}
              className={`flex gap-3 border-line p-3 not-last:border-b lg:min-h-72 lg:flex-col lg:not-last:border-r lg:not-last:border-b-0 ${
                isToday ? 'bg-electric/10' : ''
              }`}
            >
              <button
                type="button"
                onClick={() => props.onAdd(day)}
                title="Add a task on this day"
                className="flex h-fit w-13 shrink-0 items-baseline gap-1.5 text-left text-soft hover:text-ink lg:w-full"
              >
                <span
                  className={`text-lg font-semibold ${isToday ? 'text-cyan' : 'text-ink'}`}
                >
                  {date.getDate()}
                </span>
                <span className="text-sm">
                  {date.toLocaleDateString(undefined, { weekday: 'short' })}
                </span>
              </button>
              <ul className="min-w-0 flex-1 space-y-1.5">
                {props.tasks
                  .filter(({ due }) => due === day)
                  .map((task) => (
                    <li key={task.id}>
                      <button
                        type="button"
                        onClick={() => props.onOpen(task)}
                        className={`w-full rounded-lg border bg-white/4 px-2.5 py-1.5 text-left text-sm leading-snug hover:bg-white/9 ${
                          task.done ? 'border-line line-through' : TINTS[task.priority]
                        }`}
                      >
                        <span className={task.done ? 'text-soft' : 'text-ink'}>
                          {task.title}
                        </span>
                      </button>
                    </li>
                  ))}
              </ul>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function TaskForm({ task, onDone }: { task: Partial<Task>; onDone: () => void }) {
  const [title, setTitle] = useState(task.title ?? '');
  const [priority, setPriority] = useState<Priority>(task.priority ?? 'Medium');
  const [due, setDue] = useState(task.due ?? dayFromNow(0));
  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!title.trim() || !due) return;
        saveTask({
          id: task.id,
          title: title.trim(),
          priority,
          due,
          done: task.done ?? false,
        });
        onDone();
      }}
    >
      <label className="block">
        <span className="mb-1.5 block font-medium">What needs to be done?</span>
        <input
          autoFocus
          maxLength={120}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          className="field"
        />
      </label>
      <div className="flex flex-wrap gap-5">
        <div>
          <span className="mb-1.5 block font-medium">Priority</span>
          <Choice
            label="Priority"
            options={PRIORITIES}
            value={priority}
            onChange={setPriority}
          />
        </div>
        <label>
          <span className="mb-1.5 block font-medium">Due</span>
          <input
            type="date"
            required
            value={due}
            onChange={(event) => setDue(event.target.value)}
            className="field"
          />
        </label>
      </div>
      <Button type="submit" kind="primary" className="w-full" disabled={!title.trim()}>
        Save task
      </Button>
    </form>
  );
}
