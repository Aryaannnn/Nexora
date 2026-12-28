import { MongoServerError, ObjectId, type Db } from 'mongodb';

interface UserDocument {
  _id: ObjectId;
  email: string;
  passwordHash: string;
  createdAt: Date;
}

/** A user as the rest of the API sees it. `passwordHash` must never leave the API. */
export interface StoredUser {
  id: string;
  email: string;
  passwordHash: string;
  createdAt: Date;
}

export interface UsersRepository {
  /** Returns undefined if the email is already taken. */
  create: (email: string, passwordHash: string) => Promise<StoredUser | undefined>;
  findByEmail: (email: string) => Promise<StoredUser | undefined>;
  findById: (id: string) => Promise<StoredUser | undefined>;
}

const DUPLICATE_KEY = 11000; // MongoDB's error number for breaking a unique index.

/** The only file that reads or writes users. Emails must already be lowercase. */
export function createUsersRepository(db: Db): UsersRepository {
  const users = db.collection<UserDocument>('users');

  // Created before the first registration, not at startup, so that the API can still
  // start before MongoDB does. After a failure, the next registration tries again.
  let uniqueEmail: Promise<string> | undefined;
  function ensureUniqueEmail(): Promise<string> {
    uniqueEmail ??= users.createIndex({ email: 1 }, { unique: true }).catch((error) => {
      uniqueEmail = undefined;
      throw error;
    });
    return uniqueEmail;
  }

  return {
    create: async (email, passwordHash) => {
      await ensureUniqueEmail();
      const user = { _id: new ObjectId(), email, passwordHash, createdAt: new Date() };
      try {
        // Asking "is it taken?" first would let two requests at the same moment both
        // hear "no". The unique index cannot be fooled that way.
        await users.insertOne(user);
        return toStoredUser(user);
      } catch (error) {
        if (error instanceof MongoServerError && error.code === DUPLICATE_KEY) {
          return undefined;
        }
        throw error;
      }
    },

    findByEmail: async (email) => toStoredUser(await users.findOne({ email })),

    findById: async (id) =>
      ObjectId.isValid(id)
        ? toStoredUser(await users.findOne({ _id: new ObjectId(id) }))
        : undefined,
  };
}

function toStoredUser(user: UserDocument): StoredUser;
function toStoredUser(user: UserDocument | null): StoredUser | undefined;
function toStoredUser(user: UserDocument | null): StoredUser | undefined {
  if (!user) return undefined;
  const { _id, email, passwordHash, createdAt } = user;
  return { id: _id.toHexString(), email, passwordHash, createdAt };
}
