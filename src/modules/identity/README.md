# M01 Identity and access

Who is calling, and what may they do. Depends on M00.

## Owns

- Verification of Supabase access tokens (signature, issuer, audience, expiry).
- The shop team (`staff_users`): invitations, roles, activation.
- The permission matrix (`domain/permissions.ts`).
- Middleware for the other modules: `authenticate`, `requireStaff(permission?)`.

Customers sign in with the same Supabase project but are not team members: they pass `authenticate` and never `requireStaff`. Their profiles belong to M06.

## Structure

```
identity.module.ts        composition: builds the layers, exports authenticate / requireStaff
identity.routes.ts        route declarations
identity.controller.ts    HTTP only
identity.service.ts       use cases (resolve staff, invite, update member)
identity.repository.ts    Prisma access and the team lock; no rule
identity.dto.ts           Zod input schemas and output shapes
identity.types.ts         application types
identity.mappers.ts       entity → API view
identity.middleware.ts    authenticate, requireStaff
identity.token-verifier.ts  Supabase token verification
domain/
  staff.entity.ts         StaffMember and its transitions
  staff.rules.ts          pure rules (self-change, last owner, invitation, bootstrap)
  staff.permissions.ts    roles and permission matrix
  staff.errors.ts         business errors
tests/
  identity.unit.test.ts         rules, permissions, entity, token verifier
  identity.integration.test.ts  routes + service + PostgreSQL
  identity.fixtures.ts          shared helpers for the tests above
```

No state machine and no events: this module has neither.

## Routes (`/api/v1`)

| Method and path | Who | Purpose |
| --- | --- | --- |
| `GET /me` | any team member | profile, role and permissions of the caller |
| `GET /team` | `team:manage` | list members |
| `POST /team` | `team:manage` | invite `{ email, name, role }` (201) |
| `PATCH /team/:id` | `team:manage` | change `name`, `role` or `active` |

All routes need `Authorization: Bearer <access token>`.

## Rules

- The token proves identity only. Permissions come from `staff_users`, never from token claims.
- Roles: OWNER (everything), MANAGER (orders, payments, stock, prices, catalogue, customers, shop settings but not the Mobile Money receiving numbers or the team), PREPARER (orders, read only).
- An invitation is matched by e-mail the first time that person signs in; after that it is bound to their Supabase user id and cannot be taken over by another account.
- The first owner is created when `BOOTSTRAP_OWNER_EMAIL` signs in on an empty team (see `docs/runbooks/supabase-setup.md`).
- Nobody changes their own role or access. The team always keeps at least one active owner (checked in a transaction under an advisory lock).
- A deactivated member is locked out on the next request.
- Several requests of the same person arriving together on their very first login all succeed: the one that loses the race to bind the account looks again and finds it. Another Supabase account with the same e-mail is still refused.

## Using it in another module

```ts
router.get("/orders", identity.authenticate, identity.requireStaff("orders:view"), controller.list);
```

## Tests

`pnpm test`: unit tests for the rules, permissions, entity and token verifier; integration tests (real PostgreSQL) for every route. Helpers shared by all modules (test database, signing keys) are in the root `tests/support/`.
