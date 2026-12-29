import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createHashRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { queryClient } from '../../../web/src/shared/query-client';
import { startThemeSync } from '../../../web/src/shared/theme-store';
import './demo.css';
import { DemoBar, routes } from './DemoApp';
import { enterDemo } from './enter';

startThemeSync();
enterDemo();

// Addresses such as /demo/#/tasks: GitHub Pages sees only /demo/, so a refresh works.
const router = createHashRouter(routes);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <div className="demo-frame">
        <DemoBar />
        <RouterProvider router={router} />
      </div>
    </QueryClientProvider>
  </StrictMode>,
);
