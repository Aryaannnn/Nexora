/**
 * Reads Server-Sent Events from a response, one after the other. The browser has
 * EventSource for this, but that cannot send our access token or a message.
 */
export async function* readEvents<T>(response: Response): AsyncGenerator<T> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      // A network packet may end anywhere: between two events or inside a letter.
      const blocks = (rest + decoder.decode(value, { stream: true })).split('\n\n');
      rest = blocks.pop() ?? '';
      for (const block of blocks) {
        // Anything else is a heartbeat, which only keeps the connection open.
        if (block.startsWith('data: ')) yield JSON.parse(block.slice(6)) as T;
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined); // Closes the connection.
  }
}
