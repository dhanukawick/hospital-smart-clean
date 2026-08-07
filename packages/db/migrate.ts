/**
 * Apply ordered SQL migrations in ./migrations against DATABASE_URL_SYNC.
 * Uses Neon's WebSocket driver (works when raw TCP 5432 is unreliable).
 *
 * Usage (from repo root): pnpm db:migrate
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";
import { Client, neonConfig } from "@neondatabase/serverless";
import ws from "ws";

neonConfig.webSocketConstructor = ws;

const __dirname = dirname(fileURLToPath(import.meta.url));
loadEnv({ path: join(__dirname, "../../.env") });

function syncUrl(): string {
  const raw =
    process.env.DATABASE_URL_SYNC ??
    process.env.DATABASE_URL?.replace("postgresql+asyncpg://", "postgresql://").replace(
      "ssl=require",
      "sslmode=require"
    );
  if (!raw) throw new Error("DATABASE_URL_SYNC (or DATABASE_URL) is required");
  return raw;
}

async function main() {
  const client = new Client(syncUrl());
  await client.connect();
  console.log("Connected via Neon WebSocket. Applying migrations…");

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const dir = join(__dirname, "migrations");
    const files = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    for (const file of files) {
      const already = await client.query(
        "SELECT 1 FROM schema_migrations WHERE filename = $1",
        [file]
      );
      if ((already.rowCount ?? 0) > 0) {
        console.log(`skip  ${file}`);
        continue;
      }

      const sql = readFileSync(join(dir, file), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [file]);
        await client.query("COMMIT");
        console.log(`apply ${file}`);
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      }
    }

    console.log("Migrations complete.");
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("Migrate failed:", err);
  process.exit(1);
});
