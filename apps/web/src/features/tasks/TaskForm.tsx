import type { Task } from '@assistant/contracts';
import { useState, type FormEvent } from 'react';
import { Button, Choice } from '../../components/controls';
import { messageFor } from '../../shared/http';
import { draftFrom, ReminderFields, reminderFrom } from '../reminders/ReminderFields';
import { PRIORITIES } from './priorities';
import { useSaveTask } from './use-tasks';

interface TaskFormProps {
  /** Missing for a new task. */
  task?: Task;
  /** The date that a new task starts with. */
  today: string;
  onSaved: (task: Task) => void;
}

export function TaskForm({ task, today, onSaved }: TaskFormProps) {
  const [title, setTitle] = useState(task?.title ?? '');
  const [priority, setPriority] = useState(task?.priority ?? 'medium');
  const [due, setDue] = useState(task ? (task.due ?? '') : today);
  const before = task?.remindsAt ? task.reminder : undefined;
  const [draft, setDraft] = useState(() => draftFrom(before, today));
  const reminder = reminderFrom(draft);
  const save = useSaveTask();

  function submit(event: FormEvent) {
    event.preventDefault();
    const fields = { title: title.trim(), priority, due: due || null };
    // Only if it was changed. Otherwise a new title would undo "10 minutes later".
    const isChanged = JSON.stringify(draft) !== JSON.stringify(draftFrom(before, today));
    save.mutate(
      task
        ? { id: task.id, ...fields, ...(isChanged && { reminder: reminder ?? null }) }
        : { ...fields, ...(reminder && { reminder }) },
      { onSuccess: onSaved },
    );
  }

  return (
    <form className="space-y-5" onSubmit={submit}>
      <label className="block">
        <span className="mb-1.5 block font-medium">What needs to be done?</span>
        <input
          autoFocus
          required
          maxLength={120}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          className="field"
        />
      </label>
      <div className="flex flex-wrap gap-5">
        <div>
          <span className="mb-1.5 block font-medium" aria-hidden="true">
            Priority
          </span>
          <Choice
            label="Priority"
            options={PRIORITIES}
            value={priority}
            onChange={setPriority}
          />
        </div>
        <label>
          <span className="mb-1.5 block font-medium">Due (optional)</span>
          <input
            type="date"
            value={due}
            onChange={(event) => setDue(event.target.value)}
            className="field"
          />
        </label>
      </div>
      <ReminderFields draft={draft} onChange={setDraft} />
      {save.error && (
        <p role="alert" className="text-sm text-bad">
          {messageFor(save.error)}
        </p>
      )}
      <Button
        type="submit"
        kind="primary"
        className="w-full"
        disabled={!title.trim() || reminder === undefined || save.isPending}
      >
        Save task
      </Button>
    </form>
  );
}
