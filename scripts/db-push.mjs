/**
 * Applies db/schema.sql to the hosted libSQL database (Turso), and optionally
 * copies the demo data from the local SQLite file so a fresh deployment has
 * something to show.
 *
 *   TURSO_DATABASE_URL=libsql://... TURSO_AUTH_TOKEN=... npm run db:push
 *   TURSO_DATABASE_URL=libsql://... npm run db:push -- --seed
 *
 * Run `npm run seed` first to build the local demo database.
 */
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { createClient } from "@libsql/client";

const url = process.env.TURSO_DATABASE_URL;
if (!url) {
  console.error("Set TURSO_DATABASE_URL (and TURSO_AUTH_TOKEN for Turso) first.");
  process.exit(1);
}

const client = url.startsWith("file:")
  ? createClient({ url })
  : createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });

const schema = fs.readFileSync(path.join(process.cwd(), "db", "schema.sql"), "utf8");
await client.executeMultiple(schema);
console.log("schema applied");

if (process.argv.includes("--seed")) {
  const localFile = process.env.ZAMU_DB ?? path.join(process.cwd(), "db", "zamu.db");
  if (!fs.existsSync(localFile)) {
    console.error(`No local database at ${localFile}. Run \`npm run seed\` first.`);
    process.exit(1);
  }
  const local = new Database(localFile, { readonly: true });

  // Parents before children so foreign keys stay satisfied.
  const tables = [
    "organizations",
    "users",
    "user_roles",
    "sessions",
    "caregiver_profiles",
    "client_profiles",
    "agent_profiles",
    "care_recipients",
    "documents",
    "shifts",
    "applications",
    "payments",
    "journal_entries",
    "journal_lines",
    "visits",
    "ratings",
    "incidents",
    "wellbeing_checkins",
    "notifications",
    "audit_log",
    "settings",
  ];

  for (const table of tables) {
    const rows = local.prepare(`SELECT * FROM ${table}`).all();
    if (rows.length === 0) continue;
    const columns = Object.keys(rows[0]);
    const sql = `INSERT OR REPLACE INTO ${table} (${columns.join(",")}) VALUES (${columns
      .map(() => "?")
      .join(",")})`;
    for (let i = 0; i < rows.length; i += 200) {
      const chunk = rows.slice(i, i + 200);
      await client.batch(
        chunk.map((row) => ({ sql, args: columns.map((c) => row[c] ?? null) })),
        "write",
      );
    }
    console.log(`${table}: ${rows.length} rows`);
  }
  local.close();
}

const counts = await client.execute(
  "SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM shifts) AS shifts",
);
console.log("done —", JSON.stringify(counts.rows[0]));
