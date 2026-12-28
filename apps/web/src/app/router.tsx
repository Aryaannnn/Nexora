import { createBrowserRouter } from 'react-router';
import { SystemStatusPage } from '../features/system-status/SystemStatusPage';
import { Layout } from './Layout';
import { NotFoundPage } from './NotFoundPage';

export const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      // Chat takes over this address in milestone 3.
      { path: '/', element: <SystemStatusPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
