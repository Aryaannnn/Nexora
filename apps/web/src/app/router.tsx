import { createBrowserRouter, type RouteObject } from 'react-router';
import { LoginPage } from '../features/auth/LoginPage';
import { RegisterPage } from '../features/auth/RegisterPage';
import { RequireSession } from '../features/auth/RequireSession';
import { HomePage } from '../features/home/HomePage';
import { RestoreSession } from '../features/auth/RestoreSession';
import { SystemStatusPage } from '../features/system-status/SystemStatusPage';
import { Layout } from './Layout';
import { NotFoundPage } from './NotFoundPage';

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    children: [
      {
        element: <RestoreSession />,
        children: [
          {
            element: <RequireSession />,
            // Chat takes over this address in milestone 3.
            children: [{ path: '/', element: <HomePage /> }],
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
