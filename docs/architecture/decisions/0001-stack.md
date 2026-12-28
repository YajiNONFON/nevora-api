# ADR 0001: Stack

Status: accepted

- Node.js 22, Express 5, TypeScript (strict).
- PostgreSQL on Supabase, Prisma 7 for access and migrations (the `pg` driver adapter, client generated into `src/generated`, not committed). Pinned to 7 on purpose: Prisma 8 replaces `schema.prisma` migrations with a different workflow.
- Supabase Auth issues sessions; the API verifies the JWT (M01).
- Zod validates every input and the environment. Vitest and Supertest run the tests.
- Hosting: API on Render, database and auth on Supabase. Product photos are on Cloudinary (ADR 0003). Never rely on Render's disk.
- Bundler: tsup (esbuild) builds one ESM file; `tsx` runs the code in development.
- One merchant per installation: no tenant column and no multi-tenant filtering.

## ADR 0002: Roles in code, accounts in Supabase

- Supabase Auth holds credentials and sessions. The API stores no password.
- `staff_users` holds the team (role, active flag). Roles are a database enum; the permission matrix is code, tested and reviewed in pull requests.
- A token only proves who someone is. Every permission check reads `staff_users`.
- Migrations are plain SQL files in `prisma/migrations`, applied with `prisma migrate deploy`. CI applies them to an empty PostgreSQL and fails if `schema.prisma` and the migrations disagree.

## ADR 0003: Photos on Cloudinary, only their addresses in the database

- Photos are not stored in Supabase: they would use up its storage quota. They live on Cloudinary; the database keeps only their addresses (`product_images.url`). This replaces the "Supabase Storage" line of the PRD.
- Uploads are signed: the dashboard asks `POST /uploads/signature`, then sends the file straight to Cloudinary. The file never goes through the API and the API secret never leaves the server.
- A product photo address is accepted only if it is `https://res.cloudinary.com/<our cloud name>/...` or on a host listed in `IMAGE_HOSTS`.
- Cloudinary delivers resized and compressed versions through URL parameters (e.g. `w_600,q_auto,f_auto`), so the storefront does not download full-size originals.
