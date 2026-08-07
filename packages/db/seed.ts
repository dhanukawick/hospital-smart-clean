/**
 * Re-applies demo seed against Postgres (Neon or local).
 *
 * Usage: pnpm --filter @evs/db seed
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";
import { Client, neonConfig } from "@neondatabase/serverless";
import ws from "ws";

neonConfig.webSocketConstructor = ws;

const __dirname = dirname(fileURLToPath(import.meta.url));
loadEnv({ path: join(__dirname, "../../.env") });

async function main() {
  const connectionString =
    process.env.DATABASE_URL_SYNC ??
    process.env.DATABASE_URL?.replace("postgresql+asyncpg://", "postgresql://").replace(
      "ssl=require",
      "sslmode=require"
    ) ??
    "postgresql://evs:evs_dev_password@localhost:5432/hospital_evs";

  const client = new Client(connectionString);
  await client.connect();

  try {
    const seedSql = readFileSync(join(__dirname, "migrations", "004_seed.sql"), "utf8");
    await client.query(seedSql);
    console.log("Seed applied: Demo Regional Medical Center (demo-hospital.com)");
    console.log("Sample QR codes: QR-ER-01, QR-ICU-04, QR-MS-214, QR-LOBBY-A");
    console.log("Sample staff: nurse@demo-hospital.com");
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
