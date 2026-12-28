# Contributing

## Workflow

- One branch per module or small feature: `feat/M03-product-catalog`, `fix/M08-webhook-idempotency`.
- Commit messages and PR text are in English, in the imperative: `feat(catalog): add product slugs`.
- A pull request is merged only when CI is green (lint, typecheck, tests, build).
- Do not start a module before the modules it depends on are merged (see `docs/architecture/modules.md`).

## Local setup

```
pnpm install                 # also generates the Prisma client
cp .env.example .env         # then fill DATABASE_URL, SUPABASE_URL
docker run -d --name nevora-db -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:16
docker exec nevora-db createdb -U postgres nevora
docker exec nevora-db createdb -U postgres nevora_test
pnpm prisma migrate deploy   # applies prisma/migrations to DATABASE_URL
pnpm dev                     # http://localhost:4000/api/v1/health
pnpm test                    # needs the nevora_test database; it is wiped on every run
```

Changing the database: edit `prisma/schema.prisma`, run `pnpm prisma migrate dev --name what_changed`, commit the new folder in `prisma/migrations`.

## Module layout

```
src/modules/<name>/
  <name>.routes.ts       route declarations only
  <name>.controller.ts   HTTP only, no business rule
  <name>.service.ts      use cases and transactions
  <name>.repository.ts   Prisma queries
  <name>.module.ts       composition of the module
  <name>.dto.ts          Zod schemas for input and output
  <name>.types.ts        application types
  domain/                <name>.entity.ts, .rules.ts, .errors.ts (+ .events.ts, .state-machine.ts when needed)
  tests/                 <name>.unit.test.ts, <name>.integration.test.ts, <name>.fixtures.ts
  README.md              scope, routes, rules, dependencies

Shared test helpers (test database, token signing) live in the root `tests/support/`.
```

Do not create empty folders or abstractions that have no use yet.

## Shared contract

`src/contract/` is the data contract shared with `nevora-dashboard` and `nevora-web`. Change it in all three repositories in the same step, never in one only.
