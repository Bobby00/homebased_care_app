import * as fs from "node:fs";
import * as path from "node:path";
import { createClient } from "@libsql/client/web";
import { clean } from "./types";

let ready: Promise<any> | undefined;

function localClient(url: string): any {
  const req = eval("require") as NodeRequire;
  const mod = req("@libsql/client") as any;
  return mod.createClient({ url });
}

async function connect(): Promise<any> {
  if (ready) return ready;
  ready = (async () => {
    const url = process.env.TURSO_DATABASE_URL;
    if (!url) throw new Error("TURSO_DATABASE_URL is not set");
    const client = url.startsWith("file")
      ? localClient(url)
      : createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });
    if (process.env.ZAMU_AUTO_MIGRATE !== "0") {
      await client.executeMultiple(
        fs.readFileSync(path.join(process.cwd(), "db", "schema.sql"), "utf8"),
      );
    }
    return client;
  })();
  return ready;
}

async function execute(client: any, sql: string, args: unknown[]) {
  return client.execute({ sql, args: clean(args) });
}

export function remoteDb(): any {
  return {
    async all(sql: string, params?: unknown[]) {
      const client = await connect();
      const result = await execute(client, sql, clean(params));
      return (result as { rows: unknown[] }).rows;
    },
    async first(sql: string, params?: unknown[]) {
      const client = await connect();
      const result = await execute(client, sql, clean(params));
      return (result as { rows: unknown[] }).rows?.[0] ?? null;
    },
    async run(sql: string, params?: unknown[]) {
      const client = await connect();
      await execute(client, sql, clean(params));
    },
    async batch(statements: any[]) {
      const client = await connect();
      const stmtRows = statements.map((s: any) => ({ sql: s.sql, args: clean(s.params) }));
      await client.batch(stmtRows, "write");
    },
  };
}

let tail: Promise<any> = Promise.resolve();

export function remoteTransaction<T>(fn: (db: any) => Promise<T>): Promise<T> {
  const work = async (): Promise<T> => {
    const client = await connect();
    const tx = await client.transaction("write");
    try {
      const result = await fn({
        async all(sql: string, params?: unknown[]) {
          return (await execute(client, sql, clean(params))).rows;
        },
        async first(sql: string, params?: unknown[]) {
          return (await execute(client, sql, clean(params))).rows?.[0] ?? null;
        },
        async run(sql: string, params?: unknown[]) {
          return await execute(client, sql, clean(params));
        },
        async batch(statements: any[]) {
          for (const s of statements) {
            await execute(client, s.sql, clean(s.args));
          }
        },
      });
      await tx.commit();
      return result;
    } catch (error) {
      try {
        await tx.rollback();
      } catch {
        /* already rolled back */
      }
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