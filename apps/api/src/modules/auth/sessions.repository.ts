import { ObjectId, type Db } from 'mongodb';

interface SessionDocument {
  _id: ObjectId;
  userId: ObjectId;
  refreshTokenHash: string;
  createdAt: Date;
  expiresAt: Date;
}

export interface StoredSession {
  id: string;
  userId: string;
  expiresAt: Date;
}

export interface NewSession extends StoredSession {
  refreshTokenHash: string;
}

export interface SessionsRepository {
  newId: () => string;
  create: (session: NewSession) => Promise<void>;
  /** Returns undefined if the session is over or `oldHash` is not its current token. */
  replaceToken: (
    id: string,
    oldHash: string,
    newHash: string,
  ) => Promise<StoredSession | undefined>;
  isActive: (id: string, userId: string) => Promise<boolean>;
  end: (id: string) => Promise<void>;
}

/** The only file that reads or writes sessions. One session is one login. */
export function createSessionsRepository(db: Db): SessionsRepository {
  const sessions = db.collection<SessionDocument>('sessions');

  // MongoDB deletes each session once its `expiresAt` has passed. It looks only about
  // once a minute, so the queries below also check the date themselves.
  let cleanup: Promise<string> | undefined;
  function ensureCleanup(): Promise<string> {
    cleanup ??= sessions
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
      .catch((error) => {
        cleanup = undefined; // The next login tries again.
        throw error;
      });
    return cleanup;
  }

  const notExpired = () => ({ expiresAt: { $gt: new Date() } });

  return {
    newId: () => new ObjectId().toHexString(),

    create: async ({ id, userId, refreshTokenHash, expiresAt }) => {
      await ensureCleanup();
      await sessions.insertOne({
        _id: new ObjectId(id),
        userId: new ObjectId(userId),
        refreshTokenHash,
        createdAt: new Date(),
        expiresAt,
      });
    },

    replaceToken: async (id, oldHash, newHash) => {
      // Checking and replacing is one step. If two requests bring the same token at the
      // same moment, MongoDB lets only one of them through.
      const session = await sessions.findOneAndUpdate(
        { _id: new ObjectId(id), refreshTokenHash: oldHash, ...notExpired() },
        { $set: { refreshTokenHash: newHash } },
      );
      return session
        ? { id, userId: session.userId.toHexString(), expiresAt: session.expiresAt }
        : undefined;
    },

    isActive: async (id, userId) => {
      if (!ObjectId.isValid(id) || !ObjectId.isValid(userId)) return false;
      const session = await sessions.findOne(
        { _id: new ObjectId(id), userId: new ObjectId(userId), ...notExpired() },
        { projection: { _id: 1 } },
      );
      return session !== null;
    },

    end: async (id) => {
      await sessions.deleteOne({ _id: new ObjectId(id) });
    },
  };
}
