import { dbScope } from "./scope";
import { localDb } from "./local";
import { remoteDb, remoteTransaction } from "./remote";
import type { Db } from "./types";

export type { Db };

/**
 * One database, two drivers:
 *
 *   TURSO_DATABASE_URL set → hosted libSQL (Turso). This is what runs on Vercel,
 *     where the filesystem is read-only and functions are short-lived.
 *   otherwise              → local SQLite file at ZAMU_DB (db/zamu.db), used by
 *     `npm run dev`, the seed script and the tests.
 *
 * Domain code never knows which one is live.
 */
export function usingRemoteDb(): boolean {
  return Boolean(process.env.TURSO_DATABASE_URL);
}

export function getDb(): Db {
  const scoped = dbScope.getStore();
  if (scoped) return scoped as Db;
  return usingRemoteDb() ? remoteDb() : localDb();
}

let tail: Promise<unknown> = Promise.resolve();

/**
 * Runs `fn` inside one write transaction. Calls are queued: the local driver has
 * a single connection, and two simultaneous money handlers must never both read
 * a payment as pending.
 */
export async function transaction<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  if (usingRemoteDb()) return remoteTransaction(fn);

  const work = async (): Promise<T> => {
    const tx = localDb();
    const raw = (globalThis as any).__zamuDb;
    if (!raw) throw new Error("database not open");
    raw.exec("BEGIN IMMEDIATE");
    try {
      const result = await dbScope.run(tx, () => fn(tx));
      raw.exec("COMMIT");
      return result;
    } catch (error) {
      raw.exec("ROLLBACK");
      throw error;
    }
  };

  const result = tail.then(work, work);
  tail = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}