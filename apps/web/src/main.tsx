import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router/dom';
import { router } from './app/router';
import './index.css';
import { restoreSession } from './shared/auth-client';
import { queryClient, startCacheCleanup } from './shared/query-client';
import { startThemeSync } from './shared/theme-store';

startThemeSync();
startCacheCleanup();
void restoreSession();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
