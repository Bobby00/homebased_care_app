import * as fs from "node:fs";
import * as path from "node:path";

export function localFile(): string {
  return process.env.ZAMU_DB ?? path.join(process.cwd(), "db", "zamu.db");
}

function clean(params?: unknown[]): unknown[] {
  return (params ?? []).map((p) => {
    if (p === undefined) return null;
    if (typeof p === "boolean") return p ? 1 : 0;
    return p;
  });
}

function open(): any {
  const file = localFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const req = eval("require") as NodeRequire;
  const Database = req("better-sqlite3");
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  const schema = fs.readFileSync(path.join(process.cwd(), "db", "schema.sql"), "utf8");
  db.exec(schema);
  (globalThis as any).__zamuDb = db;
  return db;
}

export function localDb(): any {
  const db = (globalThis as any).__zamuDb ?? open();
  return {
    async all(sql: string, params?: unknown[]) {
      return db.prepare(sql).all(...clean(params));
    },
    async first(sql: string, params?: unknown[]) {
      const row = db.prepare(sql).get(...clean(params));
      return row ?? null;
    },
    async run(sql: string, params?: unknown[]) {
      db.prepare(sql).run(...clean(params));
    },
    async batch(statements: any[]) {
      for (const s of statements) db.prepare(s.sql).run(...clean(s.params));
    },
  };
}