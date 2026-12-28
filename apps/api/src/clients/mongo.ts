import { MongoClient } from 'mongodb';
import type { Dependency } from '../modules/health/health.service.js';

export function createMongo(uri: string, databaseName: string) {
  // The client connects on first use and reconnects by itself, so the API can
  // start before MongoDB is ready.
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 2000 });
  const db = client.db(databaseName);

  const dependency: Dependency = {
    name: 'mongodb',
    ping: async () => {
      await db.command({ ping: 1 });
      return undefined;
    },
  };

  return { client, db, dependency };
}
