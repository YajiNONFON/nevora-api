# nevora-api

REST API of NÉVORA, a cosmetics shop for Benin (prices in integer XOF, French messages).
It is the single authority for prices, stock, orders, payments and delivery. The storefront (`nevora-web`) and the merchant dashboard (`nevora-dashboard`) only display and send requests.

**Stack:** Node.js 22, Express 5, TypeScript, Zod, Pino, Vitest + Supertest. PostgreSQL (Supabase) with Prisma 7, Supabase Auth.

## Run it

```
pnpm install
cp .env.example .env
pnpm dev
curl http://localhost:4000/api/v1/health
```

| Script | Purpose |
| --- | --- |
| `pnpm dev` | start with reload |
| `pnpm test` | run all tests |
| `pnpm lint` / `pnpm typecheck` | static checks |
| `pnpm build` / `pnpm start` | production bundle in `dist/` |

## Configuration

See `.env.example`. The process refuses to start if a variable is invalid.

## Documentation

- `docs/architecture/modules.md`: the modules and their order
- `docs/architecture/conventions.md`: URLs, responses, errors, pagination, money
- `docs/architecture/decisions/`: decisions and their reasons
- `docs/runbooks/supabase-setup.md`: creating the Supabase project and the environment variables
- `docs/runbooks/scheduled-jobs.md`: the scheduler call that releases expired stock reservations
- `docs/runbooks/cloudinary-setup.md`: creating the Cloudinary account, environment variables and how photo uploads work
- `src/modules/identity/README.md`: roles, permissions and team routes
- `src/modules/store-settings/README.md`: shop identity, regional settings, checkout journeys, payment methods
- `src/modules/catalog/README.md`: categories, products, variants, photos, publication
- `src/modules/inventory/README.md`: stock, reservations, movements, alerts
- `src/modules/cart-checkout/README.md`: cart validation and server-side pricing
- `src/modules/customers/README.md`: customer profiles, addresses, guests and claiming
- `src/contract/`: the data contract shared with the two front-ends

## Status

M00 to M05 are done. M06 Customers is in review. Next: M07 Orders.
