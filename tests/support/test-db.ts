import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/nevora_test";

/** Rebuilds the test database from the real migration files, in order: the same SQL that production runs. */
export async function resetTestDatabase(): Promise<void> {
  const client = new pg.Client({ connectionString: TEST_DATABASE_URL });
  try {
    await client.connect();
  } catch (error) {
    throw new Error(
      `Cannot reach the test database at ${TEST_DATABASE_URL.replace(/:[^:@/]*@/, ":***@")}. ` +
        `Start PostgreSQL (see CONTRIBUTING.md) or set TEST_DATABASE_URL. ${(error as Error).message}`,
    );
  }
  try {
    await client.query("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;");
    const root = join(process.cwd(), "prisma", "migrations");
    const folders = readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    for (const folder of folders) await client.query(readFileSync(join(root, folder, "migration.sql"), "utf8"));
  } finally {
    await client.end();
  }
}
