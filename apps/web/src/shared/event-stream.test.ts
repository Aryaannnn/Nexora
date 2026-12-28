import { expect, it } from 'vitest';
import { readEvents } from './event-stream';

it('puts events together again when the network cuts them anywhere', async () => {
  const bytes = new TextEncoder().encode(
    'data: {"text":"Grüße 🙂"}\n\n: heartbeat\n\ndata: {"text":"a\\n\\nb"}\n\n',
  );
  const body = new ReadableStream<Uint8Array>({
    start(output) {
      for (const byte of bytes) output.enqueue(new Uint8Array([byte]));
      output.close();
    },
  });
  const events = [];
  for await (const event of readEvents(new Response(body))) events.push(event);
  expect(events).toEqual([{ text: 'Grüße 🙂' }, { text: 'a\n\nb' }]);
});
