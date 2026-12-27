# ADR 0001: Stack

Status: accepted

- Node.js 22, Express 5, TypeScript (strict).
- PostgreSQL on Supabase, Prisma for access and migrations (arrives with M01/M02, the first modules that store data).
- Supabase Auth issues sessions; the API verifies the JWT (M01).
- Zod validates every input and the environment. Vitest and Supertest run the tests.
- Hosting: API on Render, database and storage on Supabase. Never rely on Render's disk.
- Bundler: tsup (esbuild) builds one ESM file; `tsx` runs the code in development.
- One merchant per installation: no tenant column and no multi-tenant filtering.
