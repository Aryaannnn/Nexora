import { FlaskConical, Info } from 'lucide-react';
import type { RouteObject } from 'react-router';
import { Layout } from '../../../web/src/app/Layout';
import { NotFoundPage } from '../../../web/src/app/NotFoundPage';
import { ChatPage } from '../../../web/src/features/chat/ChatPage';
import { DocumentPage } from '../../../web/src/features/documents/DocumentPage';
import { DocumentsPage } from '../../../web/src/features/documents/DocumentsPage';
import { HomePage } from '../../../web/src/features/home/HomePage';
import { MemoryPage } from '../../../web/src/features/memory/MemoryPage';
import { VoicePage } from '../../../web/src/features/voice/VoicePage';
import { TasksPage } from '../../../web/src/features/tasks/TasksPage';
import { PREPARED, suggestFor } from './prepared';
import { startOver } from './store';
import { EXAMPLE_HINT, useVoiceExample } from './voice-example';

const PROMPTS = PREPARED.flatMap(({ question, card }) =>
  card ? { ...card, start: question } : [],
);
const INTRO =
  'Choose a question below and press Send. The answers are prepared, and nothing you ' +
  'write leaves this page.';

/** The real screens of apps/web. Login is missing, because the demo has no accounts. */
export const routes: RouteObject[] = [
  {
    element: <Layout canLogOut={false} canSpeak={false} canNotify={false} />,
    children: [
      {
        path: '/',
        element: (
          <HomePage prompts={PROMPTS} intro={INTRO} canSpeak={false} hasVoiceMode />
        ),
      },
      {
        path: '/chats/:chatId',
        element: <ChatPage suggestFor={suggestFor} canSpeak={false} />,
      },
      { path: '/tasks', element: <TasksPage /> },
      { path: '/memory', element: <MemoryPage note={<MadeUp />} /> },
      { path: '/documents', element: <DocumentsPage upload={<NoUpload />} /> },
      { path: '/documents/:documentId', element: <DocumentPage /> },
      { path: '/status', element: <DemoStatus /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    path: '/voice',
    element: <VoicePage example={{ use: useVoiceExample, hint: EXAMPLE_HINT }} />,
  },
];

/** Always visible, on every screen. */
export function DemoBar() {
  return (
    <aside
      aria-label="About this demo"
      className="flex shrink-0 items-center gap-x-4 gap-y-1 border-b border-warn/30 bg-[#1d1608] px-4 py-2 text-sm text-ink"
    >
      <FlaskConical
        className="hidden size-4 shrink-0 text-warn sm:block"
        aria-hidden="true"
      />
      <p className="flex-1 leading-snug">
        <strong className="font-semibold text-warn">Demo.</strong> Sample data and
        prepared answers, not the real AI.
      </p>
      <button
        type="button"
        onClick={startOver}
        className="min-h-9 shrink-0 text-soft hover:text-ink hover:underline"
      >
        Start over
      </button>
      <a
        href={import.meta.env.BASE_URL}
        className="flex min-h-9 shrink-0 items-center text-soft hover:text-ink hover:underline"
      >
        About
        <span className="sr-only sm:not-sr-only sm:pl-1">Nexora</span>
      </a>
    </aside>
  );
}

function NoUpload() {
  return (
    <p className="mt-7 flex items-start gap-3 rounded-2xl border border-line px-4 py-3.5 text-soft">
      <Info className="mt-0.5 size-5 shrink-0 text-electric" aria-hidden="true" />
      Adding files is switched off in this demo. The two files below are made up. The real
      Nexora reads your own PDF, TXT and MD files, on your computer.
    </p>
  );
}

function MadeUp() {
  return (
    <p className="mt-4 flex items-start gap-3 rounded-2xl border border-line px-4 py-3.5 text-soft">
      <Info className="mt-0.5 size-5 shrink-0 text-electric" aria-hidden="true" />
      The memories in this demo are made up, and its prepared answers do not use them.
      What you change stays in this browser tab.
    </p>
  );
}

function DemoStatus() {
  return (
    <section className="mx-auto w-full max-w-2xl px-4 py-7 sm:px-8 sm:py-12">
      <h1 className="text-3xl font-semibold tracking-tight">
        Nothing runs behind this demo
      </h1>
      <p className="mt-3 text-soft">
        In the real Nexora, this page shows whether the API, the database, the AI service
        and the two models are running on your computer, and how to fix what is not. The
        demo has none of them. It is only this web page.
      </p>
    </section>
  );
}
