import { defineConfig } from "prisma/config";

/**
 * Prisma CLI configuration (migrations, generate).
 * Migrations need a direct (non-pooled) connection: set DIRECT_URL on Supabase, where DATABASE_URL points to the pooler.
 */
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "postgresql://localhost:5432/nevora" },
});
