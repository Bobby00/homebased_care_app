import * as fs from "node:fs";
import * as path from "node:path";
import { createClient } from "@libsql/client";
import { clean } from "./types";

export function localFile(): string {
  return process.env.ZAMU_DB ?? path.join(process.cwd(), "db", "zamu.db");
}

let _client: any;

export function localDb(): any {
  const file = localFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!_client) {
    const client = createClient({ url: `file:${file}` });
    // Set busy timeout via PRAGMA - best effort
    try { client.execute({ sql: "PRAGMA busy_timeout = 30000", args: [] }); } catch {}
    try { client.execute({ sql: "PRAGMA journal_mode = WAL", args: [] }); } catch {}
    // Auto-migrate schema
    if (process.env.ZAMU_AUTO_MIGRATE !== "0") {
      const schema = fs.readFileSync(path.join(process.cwd(), "db", "schema.sql"), "utf8");
      try { client.executeMultiple(schema); } catch {}
    }
    _client = client;
  }
  return {
    async all(sql: string, params?: unknown[]) {
      const result = await _client.execute({ sql, args: clean(params) });
      return result.rows;
    },
    async first(sql: string, params?: unknown[]) {
      const result = await _client.execute({ sql, args: clean(params) });
      return result.rows[0] ?? null;
    },
    async run(sql: string, params?: unknown[]) {
      await _client.execute({ sql, args: clean(params) });
    },
    async batch(statements: any[]) {
      const stmts = statements.map((s: any) => ({ sql: s.sql, args: clean(s.params) }));
      await _client.batch(stmts, "write");
    },
  };
}

export { clean };