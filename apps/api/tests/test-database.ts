import { MongoClient } from 'mongodb';

const uri = process.env.MONGODB_TEST_URI ?? 'mongodb://127.0.0.1:27017';
const name = process.env.MONGODB_TEST_DATABASE ?? 'assistant_test';

/**
 * Connects to a database that exists only for tests, because they delete everything
 * in it. The name check makes it impossible to point them at real data by accident.
 */
export async function connectTestDatabase() {
  if (!name.endsWith('_test')) {
    throw new Error(`Refusing to run: "${name}" does not end in "_test"`);
  }

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 3000 });
  await client.connect().catch((cause: unknown) => {
    const hint = 'These tests need MongoDB. Run: docker compose up mongodb --wait';
    throw new Error(hint, { cause });
  });

  const db = client.db(name);
  return {
    db,
    clear: () => db.collection('users').deleteMany({}),
    close: async () => {
      await db.dropDatabase();
      await client.close();
    },
  };
}
