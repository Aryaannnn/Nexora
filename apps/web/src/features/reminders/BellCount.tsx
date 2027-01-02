import { useReminders } from './use-reminders';

/** The number next to the bell. */
export function BellCount({ className = '' }: { className?: string }) {
  const count = useReminders().data?.due.length ?? 0;
  if (count === 0) return null;
  return (
    <span
      className={`flex h-5 min-w-5 items-center justify-center rounded-full bg-cyan px-1.5 text-xs font-semibold text-black ${className}`}
    >
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">, {count} waiting</span>
    </span>
  );
}
