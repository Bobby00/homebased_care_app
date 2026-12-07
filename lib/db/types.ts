/**
 * Narrow database interface used by every domain module.
 *
 * Deliberately D1-shaped (`all` / `first` / `run` / `batch` with `?`
 * placeholders) so the local SQLite file and the hosted libSQL database are
 * interchangeable.
 */
export interface Db {
  all<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  first<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  run(sql: string, params?: unknown[]): Promise<void>;
  batch(statements: { sql: string; params?: unknown[] }[]): Promise<void>;
}

/** Normalises values both drivers accept (no booleans, no undefined). */
export function clean(params?: unknown[]): unknown[] {
  return (params ?? []).map((p) => {
    if (p === undefined) return null;
    if (typeof p === "boolean") return p ? 1 : 0;
    return p;
  });
}
