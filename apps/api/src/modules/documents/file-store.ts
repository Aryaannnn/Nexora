import { mkdir, open, readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';

/** The folder with the files. No other code in this service touches it. */
export interface FileStore {
  /**
   * Saves what arrives under a temporary name, until `keep` is called. If anything
   * fails, also in `check`, nothing stays behind.
   */
  save: (id: string, source: Readable, check: (piece: Buffer) => void) => Promise<void>;
  keep: (id: string) => Promise<void>;
  /** Works also if the file is gone already. */
  remove: (id: string) => Promise<void>;
  /** Call it before the first upload: removes those that a restart cut off. */
  prepare: () => Promise<void>;
}

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const HALF = '.part';

export function createFileStore(folder: string): FileStore {
  /** The only place that makes a path. Anything but our own random IDs is refused. */
  function pathOf(id: string): string {
    if (!ID.test(id)) throw new Error('this is not the ID of a file');
    return join(folder, id);
  }

  return {
    save: async (id, source, check) => {
      const path = pathOf(id);
      const file = await open(path + HALF, 'wx', 0o600); // "wx" never replaces a file.
      try {
        // Without `destroyOnReturn`, a refused upload would lose its connection, and the
        // person would never see why.
        for await (const piece of source.iterator({ destroyOnReturn: false })) {
          check(piece as Buffer);
          await file.appendFile(piece as Buffer);
        }
        await file.sync();
        await file.close();
      } catch (error) {
        await file.close().catch(() => {});
        await rm(path + HALF, { force: true });
        throw error;
      }
    },

    keep: async (id) => rename(pathOf(id) + HALF, pathOf(id)),

    remove: async (id) => {
      const path = pathOf(id);
      await rm(path + HALF, { force: true });
      await rm(path, { force: true });
    },

    prepare: async () => {
      await mkdir(folder, { recursive: true });
      const names = await readdir(folder);
      const halves = names.filter(
        (name) => name.endsWith(HALF) && ID.test(name.slice(0, -HALF.length)),
      );
      await Promise.all(halves.map((name) => rm(join(folder, name), { force: true })));
    },
  };
}
