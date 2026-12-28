import { ObjectId, type Db } from 'mongodb';

interface SessionDocument {
  _id: string; // Our own random ID, not MongoDB's. See createSessionId.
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
  create: (session: NewSession) => Promise<void>;
  /** Returns undefined if the session is over or `oldHash` is not its current token. */
  replaceToken: (
    id: string,
    oldHash: string,
    newHash: string,
  ) => Promise<StoredSession | undefined>;
  isActive: (id: string, userId: string) => Promise<boolean>;
  /** Ends the session only if this is its current token. */
  endByToken: (id: string, refreshTokenHash: string) => Promise<void>;
  /** Ends the session without asking for proof. Only for a token that was reused. */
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
    create: async ({ id, userId, refreshTokenHash, expiresAt }) => {
      await ensureCleanup();
      await sessions.insertOne({
        _id: id,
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
        { _id: id, refreshTokenHash: oldHash, ...notExpired() },
        { $set: { refreshTokenHash: newHash } },
      );
      return session
        ? { id, userId: session.userId.toHexString(), expiresAt: session.expiresAt }
        : undefined;
    },

    isActive: async (id, userId) => {
      if (!ObjectId.isValid(userId)) return false;
      const session = await sessions.findOne(
        { _id: id, userId: new ObjectId(userId), ...notExpired() },
        { projection: { _id: 1 } },
      );
      return session !== null;
    },

    endByToken: async (id, refreshTokenHash) => {
      await sessions.deleteOne({ _id: id, refreshTokenHash });
    },

    end: async (id) => {
      await sessions.deleteOne({ _id: id });
    },
  };
}
