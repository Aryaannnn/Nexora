import type { AnswerReminder, DueReminder } from '@assistant/contracts';
import { AlarmClock, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../../components/controls';
import { messageFor } from '../../shared/http';
import { useToday } from '../tasks/days';
import { useAnswerReminder } from './use-reminders';
import { describeDueReminder } from './words';

const ICON: LucideIcon = AlarmClock;

/** One reminder that has come, with its three buttons. */
export function ReminderItem({ due, corner }: { due: DueReminder; corner?: ReactNode }) {
  const today = useToday();
  const answer = useAnswerReminder();
  const press = (action: AnswerReminder['action']) =>
    answer.mutate({ id: due.id, action });
  const button = (action: AnswerReminder['action'], label: string) => (
    <Button
      kind={action === 'done' ? 'primary' : 'quiet'}
      className="min-h-9! px-2.5! text-sm"
      disabled={answer.isPending}
      onClick={() => press(action)}
    >
      {label}
    </Button>
  );

  return (
    <div>
      <div className="flex items-start gap-3">
        <ICON className="mt-0.5 size-5 shrink-0 text-cyan" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          {/* Plain text, because the model may have chosen these words. */}
          <p className="font-medium [overflow-wrap:anywhere]">{due.title}</p>
          <p className={`text-sm ${due.isMissed ? 'text-warn' : 'text-soft'}`}>
            {describeDueReminder(due, today)}
          </p>
        </div>
        {corner}
      </div>
      <div role="group" aria-label={due.title} className="mt-3 flex flex-wrap gap-1.5">
        {button('done', due.isRepeating ? 'Done for now' : 'Done')}
        {button('later', '10 minutes later')}
        {button('tomorrow', 'Tomorrow')}
      </div>
      {answer.error && (
        <p role="alert" className="mt-2 text-sm text-bad">
          {messageFor(answer.error)}
        </p>
      )}
    </div>
  );
}
