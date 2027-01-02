import { MongoClient } from 'mongodb';

const uri = process.env.MONGODB_TEST_URI ?? 'mongodb://127.0.0.1:27017';

/**
 * Connects to a database that exists only for tests, because they delete everything in
 * it. The name always ends in "_test", so it can never be the real one. Each test file
 * uses its own label: files run at the same time and must not empty each other's data.
 */
export async function connectTestDatabase(
  label:
    | 'auth'
    | 'sessions'
    | 'chat'
    | 'streaming'
    | 'changes'
    | 'tools'
    | 'tasks'
    | 'task-tools'
    | 'reminders'
    | 'cards'
    | 'documents'
    | 'document-answers'
    | 'receipts'
    | 'memories'
    | 'memory-answers',
) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 3000 });
  await client.connect().catch((cause: unknown) => {
    const hint = 'These tests need MongoDB. Run: docker compose up mongodb --wait';
    throw new Error(hint, { cause });
  });

  const db = client.db(`assistant_${label}_test`);
  return {
    db,
    clear: async () => {
      const names = [
        ...['users', 'sessions', 'conversations', 'messages', 'tasks'],
        ...['documents', 'memories', 'memorySettings', 'declinedMemories'],
      ];
      await Promise.all(names.map((name) => db.collection(name).deleteMany({})));
    },
    close: async () => {
      await db.dropDatabase();
      await client.close();
    },
  };
}
