import { Pool } from "pg";
import { seedPostgres } from "../lib/db";
import fs from "fs";
import path from "path";

async function main() {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    console.log("No DATABASE_URL set — Twiggy uses embedded store automatically seeded from data/*.json.");
    process.exit(0);
  }

  const pool = new Pool({
    connectionString: dbUrl,
    ssl: dbUrl.includes("localhost") ? undefined : { rejectUnauthorized: false },
  });

  try {
    const schemaSql = fs.readFileSync(path.join(process.cwd(), "sql", "schema.sql"), "utf8");
    await pool.query(schemaSql);
    await seedPostgres(pool);
    const { rows: rCount } = await pool.query("SELECT COUNT(*)::int AS c FROM restaurants");
    const { rows: dCount } = await pool.query("SELECT COUNT(*)::int AS c FROM dishes");
    console.log(`Seeded Postgres successfully: ${rCount[0].c} restaurants, ${dCount[0].c} dishes.`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
