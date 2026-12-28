import type { StudyPlan } from '@assistant/contracts';
import { CalendarDays, ListPlus, Pencil, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Button, IconButton, LINK } from '../../components/controls';
import { messageFor } from '../../shared/http';
import { filterFor, useToday, writeDay } from '../tasks/days';
import { useCardAction, type CardPlace } from './use-cards';

const STATUS: Record<StudyPlan['status'], { text: string; colour: string }> = {
  waiting: { text: 'Not added yet', colour: 'text-warn' },
  adding: { text: 'Adding…', colour: 'text-cyan' },
  added: { text: 'Added to your tasks', colour: 'text-good' },
  declined: { text: 'Not added', colour: 'text-soft' },
};

interface PlanCardProps {
  plan: StudyPlan;
  /** Missing while an answer is being written. Then nothing can be chosen yet. */
  place?: CardPlace;
}

/** A study plan. It becomes tasks only when the person presses the button. */
export function PlanCard({ plan, place }: PlanCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const answer = useCardAction(place);
  const today = useToday();
  const { text, colour } = STATUS[plan.status];
  const isWaiting = plan.status === 'waiting';
  const isLate = plan.steps.some(({ due }) => due < today);
  const isBlocked = !place || answer.isPending;

  const choose = (choice: 'add' | 'decline') =>
    answer.mutate({ kind: 'answer-plan', choice, version: plan.version });

  return (
    <section
      aria-label="Study plan"
      className="glass w-full max-w-xl rounded-2xl p-4 text-sm sm:p-5"
    >
      <div className="flex items-start gap-3">
        <CalendarDays className="mt-0.5 size-4 shrink-0 text-cyan" aria-hidden="true" />
        {/* Plain text, because the model wrote it. */}
        <h3 className="min-w-0 font-medium [overflow-wrap:anywhere]">
          Study plan: {plan.goal}
        </h3>
        <span role="status" className={`ml-auto shrink-0 ${colour}`}>
          {text}
        </span>
      </div>
      {isWaiting && isEditing ? (
        <PlanForm
          plan={plan}
          place={place}
          today={today}
          onClose={() => setIsEditing(false)}
        />
      ) : (
        <>
          <ol className="mt-3 divide-y divide-line">
            {plan.steps.map(({ id, title, due }) => (
              <li key={id} className="flex flex-col gap-x-4 py-2 sm:flex-row">
                <span className="shrink-0 text-soft sm:w-36">{writeDay(due)}</span>
                <span className="min-w-0 [overflow-wrap:anywhere]">{title}</span>
              </li>
            ))}
          </ol>
          {isWaiting && plan.wasAddedBefore && (
            <p className="mt-3 text-warn">
              You already added a plan for this message. Adding this one too gives you
              both.
            </p>
          )}
          {isWaiting && isLate && (
            <p className="mt-3 text-warn">
              This plan has a date in the past. Edit it and choose new dates.
            </p>
          )}
          {answer.error && (
            <p role="alert" className="mt-3 text-bad">
              {messageFor(answer.error)}
            </p>
          )}
          {isWaiting && (
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                kind="primary"
                icon={ListPlus}
                disabled={isBlocked || isLate}
                onClick={() => choose('add')}
              >
                Add to my tasks
              </Button>
              <Button
                icon={Pencil}
                disabled={isBlocked}
                onClick={() => {
                  answer.reset();
                  setIsEditing(true);
                }}
              >
                Edit
              </Button>
              <Button disabled={isBlocked} onClick={() => choose('decline')}>
                No thanks
              </Button>
            </div>
          )}
          {plan.status === 'added' && (
            <Link
              to={`/tasks?show=${filterFor({ due: plan.steps.at(-1)?.due ?? null, isDone: false }, today)}`}
              className={`mt-3 inline-block ${LINK} underline`}
            >
              Open Tasks
            </Link>
          )}
        </>
      )}
    </section>
  );
}

interface PlanFormProps extends PlanCardProps {
  today: string;
  onClose: () => void;
}

function PlanForm({ plan, place, today, onClose }: PlanFormProps) {
  const [steps, setSteps] = useState<StudyPlan['steps'][number][]>(plan.steps);
  // The version that the person started from. If it changed meanwhile, saving is refused.
  const [version] = useState(plan.version);
  const save = useCardAction(place);

  const change = (id: string, fields: { title?: string; due?: string }) =>
    setSteps(steps.map((step) => (step.id === id ? { ...step, ...fields } : step)));

  function submit(event: FormEvent) {
    event.preventDefault();
    const [first, ...rest] = steps;
    if (!first) return;
    save.mutate(
      { kind: 'edit-plan', change: { version, steps: [first, ...rest] } },
      { onSuccess: onClose },
    );
  }

  return (
    <form
      onSubmit={submit}
      onKeyDown={(event) => event.key === 'Escape' && onClose()}
      className="mt-3 space-y-3"
    >
      <ol className="space-y-3">
        {steps.map(({ id, title, due }, index) => (
          <li key={id} className="flex items-center gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row">
              <input
                required
                aria-label={`Step ${index + 1}`}
                maxLength={120}
                value={title}
                onChange={({ target }) => change(id, { title: target.value })}
                className="field min-w-0 flex-1"
              />
              <input
                required
                type="date"
                aria-label={`Date of step ${index + 1}`}
                min={today}
                value={due}
                onChange={({ target }) => change(id, { due: target.value })}
                className="field sm:w-40"
              />
            </div>
            {steps.length > 1 && (
              <IconButton
                icon={X}
                label={`Remove step ${index + 1}`}
                onClick={() => setSteps(steps.filter((step) => step.id !== id))}
              />
            )}
          </li>
        ))}
      </ol>
      {save.error && (
        <p role="alert" className="text-bad">
          {messageFor(save.error)}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button
          type="submit"
          kind="primary"
          disabled={
            !place ||
            save.isPending ||
            steps.some(({ title, due }) => !title.trim() || !due)
          }
        >
          Save plan
        </Button>
      </div>
    </form>
  );
}
