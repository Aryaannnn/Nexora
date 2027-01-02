import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { IconButton } from '../../components/controls';
import { notify } from './notifications';
import { ReminderItem } from './ReminderItem';
import { useFreshTasks, useReminders } from './use-reminders';

const AT_ONCE = 2; // More would cover the page. The bell has all of them.

/**
 * Shows what has come above the page, also what was missed while the computer was off.
 * Closing it here only puts it away: it stays in the bell until it is answered.
 */
export function ReminderPopups({ canNotify = true }: { canNotify?: boolean }) {
  const { data } = useReminders();
  const due = data?.due;
  const [closed, setClosed] = useState<string[]>([]);
  useFreshTasks(due);
  useEffect(() => {
    if (canNotify && due?.length) void notify(due);
  }, [canNotify, due]);

  const open = (due ?? []).filter(({ id }) => !closed.includes(id));
  const more = open.length - AT_ONCE;
  return (
    <section
      aria-label="New reminders"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 top-(--popups-top,0.75rem) z-30 flex flex-col gap-3 sm:left-auto sm:w-96"
    >
      {open.slice(0, AT_ONCE).map((one) => (
        <div
          key={one.id}
          className="glass-float pointer-events-auto animate-rise rounded-2xl p-4"
        >
          <ReminderItem
            due={one}
            corner={
              <IconButton
                icon={X}
                size="small"
                label={`Close ${one.title}`}
                onClick={() => setClosed([...closed, one.id])}
              />
            }
          />
        </div>
      ))}
      {more > 0 && (
        <p className="glass-float pointer-events-auto rounded-2xl px-4 py-2.5 text-sm text-soft">
          {more === 1 ? '1 more reminder is' : `${more} more reminders are`} under
          “Reminders”.
        </p>
      )}
    </section>
  );
}
