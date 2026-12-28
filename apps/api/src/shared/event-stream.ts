import type { Response } from 'express';

const HEARTBEAT_MS = 15_000;

/**
 * Sends Server-Sent Events: a response that stays open, with one "data:" block per
 * event. It begins with the first event, so until then an error can still be answered
 * in the ordinary way.
 */
export function createEventStream<T>(res: Response, heartbeatMs = HEARTBEAT_MS) {
  let heartbeat: NodeJS.Timeout | undefined;

  function write(block: string): void {
    // The browser may have left. That is fine, but there is nobody to write to.
    if (res.destroyed || res.writableEnded) return;
    res.write(`${block}\n\n`);
    // Something on the way may close a connection that is silent for long. Lines that
    // start with ":" are comments, which browsers skip.
    clearTimeout(heartbeat);
    heartbeat = setTimeout(() => write(': heartbeat'), heartbeatMs);
  }
  res.on('close', () => clearTimeout(heartbeat));

  return {
    hasStarted: () => res.headersSent,
    send: (event: T): void => {
      if (!res.headersSent) {
        res.setHeader('content-type', 'text/event-stream; charset=utf-8');
        res.setHeader('x-accel-buffering', 'no'); // Asks proxies not to collect events.
      }
      write(`data: ${JSON.stringify(event)}`);
    },
    close: (): void => {
      clearTimeout(heartbeat);
      res.end();
    },
  };
}
