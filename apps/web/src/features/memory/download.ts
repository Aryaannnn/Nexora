import type { Memory } from '@assistant/contracts';

/** Saves the memories as a file that people and programs can read. */
export function downloadMemories(memories: Memory[], now = new Date()): void {
  const content = {
    from: 'Nexora',
    savedAt: now.toISOString(),
    memories: memories.map(({ id: _id, ...memory }) => memory),
  };
  const file = new Blob([JSON.stringify(content, null, 2)], { type: 'application/json' });
  const address = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = address;
  link.download = `nexora-memories-${now.toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(address), 1000); // The browser reads it first.
}
