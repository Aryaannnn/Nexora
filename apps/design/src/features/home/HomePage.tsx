import { Code, FileText, Lightbulb, ListChecks, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Orb } from '../../components/Orb';
import { Particles } from '../../components/Particles';
import { greeting } from '../../data/dates';
import { openChat, send, useApp } from '../../data/store';
import { Composer } from '../chat/Composer';

const PROMPTS: { icon: LucideIcon; label: string; prompt: string }[] = [
  {
    icon: Lightbulb,
    label: 'Explain something to me',
    prompt: 'Explain how artificial intelligence works.',
  },
  {
    icon: FileText,
    label: 'Summarize my documents',
    prompt: 'Summarize my documents and tell me where they disagree.',
  },
  {
    icon: Code,
    label: 'Help me write code',
    prompt: 'Write a TypeScript function that retries a failed request.',
  },
  {
    icon: ListChecks,
    label: 'Manage my daily tasks',
    prompt: 'Which of my tasks should I do first today?',
  },
];

export function HomePage() {
  const chats = useApp((state) => state.chats);
  const openTasks = useApp((state) => state.tasks.filter(({ done }) => !done).length);
  const [isAwake, setIsAwake] = useState(false);

  return (
    <div className="relative h-full overflow-y-auto">
      <Particles />
      <div className="relative mx-auto flex min-h-full max-w-4xl flex-col items-center justify-center px-4 py-6 sm:px-8">
        <Orb
          mood={isAwake ? 'listening' : 'idle'}
          className="-mb-6 w-[min(19rem,68vw,38vh)]"
        />
        <h1 className="max-w-2xl text-center text-[clamp(1.75rem,4.4vw,2.7rem)] leading-[1.12] font-semibold tracking-[-0.025em] text-balance">
          {greeting()} <br />
          How can I help you today?
        </h1>
        <p className="mt-3 text-center text-soft text-balance sm:text-lg">
          Your intelligent assistant, ready to think, create and execute.
        </p>

        <div
          className="mt-7 w-full max-w-3xl"
          onFocus={() => setIsAwake(true)}
          onBlur={() => setIsAwake(false)}
        >
          <Composer />
        </div>

        <ul className="mt-4 grid w-full max-w-3xl grid-cols-2 gap-2.5 lg:grid-cols-4">
          {PROMPTS.map(({ icon: Icon, label, prompt }) => (
            <li key={label}>
              <button
                type="button"
                onClick={() => {
                  useApp.setState({ chatId: null });
                  send(prompt);
                }}
                className="glass group flex h-full w-full flex-col gap-3 rounded-2xl p-4 text-left text-[0.95rem] leading-snug transition-[border-color,box-shadow] hover:border-electric/60 hover:shadow-[0_0_34px_-12px_#4f8dff]"
              >
                <Icon className="size-5 text-electric transition-colors group-hover:text-cyan" />
                {label}
              </button>
            </li>
          ))}
        </ul>

        <section className="mt-8 w-full max-w-3xl">
          <div className="flex items-baseline justify-between">
            <h2 className="font-semibold">Recent activity</h2>
            <span className="text-sm text-soft">
              {openTasks} open {openTasks === 1 ? 'task' : 'tasks'}
            </span>
          </div>
          <ul className="mt-2 divide-y divide-line">
            {chats.slice(0, 3).map((chat) => (
              <li key={chat.id}>
                <button
                  type="button"
                  onClick={() => openChat(chat.id)}
                  className="flex min-h-12 w-full items-center justify-between gap-4 text-left text-soft transition-colors hover:text-ink"
                >
                  <span className="truncate">{chat.title}</span>
                  <span className="shrink-0 text-sm">{chat.when}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
