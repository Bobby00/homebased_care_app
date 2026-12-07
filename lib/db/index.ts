import { dbScope } from "./scope";
import { localDb, clean } from "./local";
import { remoteDb } from "./remote";
import type { Db } from "./types";

export type { Db };

/**
 * One database, two drivers:
 *   TURSO_DATABASE_URL set → hosted libSQL (Turso), used on Vercel.
 *   otherwise              → local SQLite file with libSQL client.
 */
export function usingRemoteDb(): boolean {
  return Boolean(process.env.TURSO_DATABASE_URL);
}

export function getDb(): Db {
  const scoped = dbScope.getStore();
  if (scoped) return scoped as Db;
  return usingRemoteDb() ? remoteDb() : localDb();
}

/**
 * Runs a callback inside a database context.
 * Gets a Db instance (local or remote) and passes it to the callback.
 *
 * On Vercel, this uses the hosted Turso database.
 * Locally, this uses the SQLite file at ZAMU_DB.
 */
let tail: Promise<void> = Promise.resolve();

export async function dbContext<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  const work = async (): Promise<T> => {
    const db = getDb();
    return await fn(db as Db);
  };
  const result = tail.then(work, work);
  tail = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}