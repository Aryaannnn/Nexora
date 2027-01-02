import { useState } from 'react';
import { Link } from 'react-router';
import { Button, LINK } from '../../components/controls';
import { Dialog } from '../../components/Dialog';
import { messageFor } from '../../shared/http';
import { useToday } from '../tasks/days';
import { useTasks } from '../tasks/use-tasks';
import { notificationState, turnOff, turnOn } from './notifications';
import { ReminderItem } from './ReminderItem';
import { useReminders } from './use-reminders';
import { describeMoment, describeRepeat } from './words';

/** What the bell opens: what has come, what comes next, and the setting. */
export function RemindersDialog(props: { canNotify: boolean; onClose: () => void }) {
  const { canNotify, onClose } = props;
  const { data, error } = useReminders();
  return (
    <Dialog title="Reminders" onClose={onClose}>
      {error && (
        <p role="alert" className="mb-4 text-bad">
          {messageFor(error)}
        </p>
      )}
      {data?.due.length === 0 && <p className="text-soft">Nothing is waiting for you.</p>}
      <ul className="space-y-5">
        {data?.due.map((one) => (
          <li key={one.id}>
            <ReminderItem due={one} />
          </li>
        ))}
      </ul>
      <NextReminders onClose={onClose} />
      {canNotify && <NotificationSetting />}
    </Dialog>
  );
}

function NextReminders({ onClose }: { onClose: () => void }) {
  const today = useToday();
  const { data: tasks } = useTasks();
  const next = (tasks ?? [])
    .flatMap(({ id, title, reminder, remindsAt }) =>
      reminder && remindsAt ? { id, title, reminder, remindsAt } : [],
    )
    .sort((a, b) => a.remindsAt.localeCompare(b.remindsAt));
  return (
    <section className="mt-6 border-t border-line pt-4">
      <h3 className="font-medium">Coming next</h3>
      {next.length === 0 && (
        <p className="mt-1 text-sm text-soft">
          No reminder is set. Set one with a task, or write “Remind me tomorrow at 9 to …”
          in a chat.
        </p>
      )}
      <ul className="mt-2 space-y-2">
        {next.slice(0, 10).map(({ id, title, reminder, remindsAt }) => (
          <li key={id} className="text-sm">
            <span className="[overflow-wrap:anywhere]">{title}</span>
            <span className="block text-soft">
              {[describeMoment(remindsAt, today), describeRepeat(reminder.weekdays)]
                .filter(Boolean)
                .join(', ')}
            </span>
          </li>
        ))}
      </ul>
      <Link
        to="/tasks?show=upcoming"
        onClick={onClose}
        className={`mt-3 inline-block text-sm ${LINK} underline`}
      >
        Change them under Tasks
      </Link>
    </section>
  );
}

const STATES = {
  impossible:
    'This browser cannot show notifications for Nexora. You see reminders here, while Nexora is open.',
  blocked:
    'You have blocked notifications for this page. You can allow them in the settings of your browser.',
  off: 'Nexora can also show a notification outside this window, while it is open in a tab. It comes from this page and needs no service on the internet. It shows the title of the task, and anyone who sees your screen can read it.',
  on: 'Nexora also shows a notification outside this window, while it is open in a tab.',
};

function NotificationSetting() {
  const [state, setState] = useState(notificationState);
  return (
    <section className="mt-5 border-t border-line pt-4">
      <h3 className="font-medium">Browser notifications</h3>
      <p className="mt-1 text-sm text-soft">{STATES[state]}</p>
      {state === 'off' && (
        <Button className="mt-3" onClick={() => void turnOn().then(setState)}>
          Allow notifications
        </Button>
      )}
      {state === 'on' && (
        <Button className="mt-3" onClick={() => setState(turnOff())}>
          Turn off
        </Button>
      )}
    </section>
  );
}
