import { createBrowserRouter, type RouteObject } from 'react-router';
import { LoginPage } from '../features/auth/LoginPage';
import { RegisterPage } from '../features/auth/RegisterPage';
import { RequireSession } from '../features/auth/RequireSession';
import { RestoreSession } from '../features/auth/RestoreSession';
import { ChatPage } from '../features/chat/ChatPage';
import { DocumentPage } from '../features/documents/DocumentPage';
import { DocumentsPage } from '../features/documents/DocumentsPage';
import { HomePage } from '../features/home/HomePage';
import { MemoryPage } from '../features/memory/MemoryPage';
import { ReminderPopups } from '../features/reminders/ReminderPopups';
import { VoicePage } from '../features/voice/VoicePage';
import { SystemStatusPage } from '../features/system-status/SystemStatusPage';
import { TasksPage } from '../features/tasks/TasksPage';
import { Layout } from './Layout';
import { NotFoundPage } from './NotFoundPage';

/** Reminders come in voice mode too. */
function VoiceWithReminders() {
  return (
    <>
      <VoicePage />
      <ReminderPopups />
    </>
  );
}

export const routes: RouteObject[] = [
  {
    // Without the frame, because voice mode covers the whole screen.
    element: <RestoreSession />,
    children: [
      {
        element: <RequireSession />,
        // One route for both, so a new chat gets its address without a new start.
        children: [{ path: '/voice/:chatId?', element: <VoiceWithReminders /> }],
      },
    ],
  },
  {
    element: <Layout />,
    children: [
      {
        element: <RestoreSession />,
        children: [
          {
            element: <RequireSession />,
            children: [
              { path: '/', element: <HomePage /> },
              { path: '/chats/:chatId', element: <ChatPage /> },
              { path: '/tasks', element: <TasksPage /> },
              { path: '/memory', element: <MemoryPage /> },
              { path: '/documents', element: <DocumentsPage /> },
              { path: '/documents/:documentId', element: <DocumentPage /> },
            ],
          },
          { path: '/login', element: <LoginPage /> },
          { path: '/register', element: <RegisterPage /> },
        ],
      },
      // Open to everyone: when login is broken, this page helps to find out why.
      { path: '/status', element: <SystemStatusPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
