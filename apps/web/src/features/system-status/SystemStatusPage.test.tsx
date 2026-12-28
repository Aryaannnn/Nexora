import type { HealthReport } from '@assistant/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SystemStatusPage } from './SystemStatusPage';

function report(aiStatus: 'up' | 'down'): HealthReport {
  return {
    service: 'api',
    status: aiStatus === 'up' ? 'ok' : 'degraded',
    checkedAt: '2026-01-01T10:00:00.000Z',
    checks: [
      { name: 'mongodb', status: 'up', latencyMs: 3 },
      { name: 'ai-service', status: aiStatus, latencyMs: 12 },
    ],
  };
}

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SystemStatusPage />
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('SystemStatusPage', () => {
  it('says so when everything works', async () => {
    vi.stubGlobal('fetch', async () => Response.json(report('up')));
    renderPage();
    expect(await screen.findByText('Everything is running')).toBeInTheDocument();
  });

  it('names the service that failed', async () => {
    vi.stubGlobal('fetch', async () => Response.json(report('down')));
    renderPage();
    expect(await screen.findByText('AI service is not responding')).toBeInTheDocument();
    expect(screen.getByText('Down')).toBeInTheDocument();
  });

  it('says how to fix a missing model', async () => {
    const missing = report('up');
    missing.checks.push({ name: 'chat-model', status: 'down', latencyMs: 2 });
    vi.stubGlobal('fetch', async () => Response.json(missing));
    renderPage();
    expect(await screen.findByText('Chat model is not downloaded')).toBeInTheDocument();
    expect(screen.getByText(/ollama pull/)).toBeInTheDocument();
  });

  it('does not keep showing old good news after the API fails', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(report('up')))
      .mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);
    renderPage();
    await screen.findByText('Everything is running');

    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));

    expect(await screen.findByText('Node.js API is not responding')).toBeInTheDocument();
    expect(screen.queryByText('MongoDB')).not.toBeInTheDocument();
  });
});
