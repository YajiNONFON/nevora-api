# M01 Identity and access

Who is calling, and what may they do. Depends on M00.

## Owns

- Verification of Supabase access tokens (signature, issuer, audience, expiry).
- The shop team (`staff_users`): invitations, roles, activation.
- The permission matrix (`domain/permissions.ts`).
- Middleware for the other modules: `authenticate`, `requireStaff(permission?)`.

Customers sign in with the same Supabase project but are not team members: they pass `authenticate` and never `requireStaff`. Their profiles belong to M06.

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
- Roles: OWNER (everything), MANAGER (orders, payments, stock, prices), PREPARER (orders, read only).
- An invitation is matched by e-mail the first time that person signs in; after that it is bound to their Supabase user id and cannot be taken over by another account.
- The first owner is created when `BOOTSTRAP_OWNER_EMAIL` signs in on an empty team (see `docs/runbooks/supabase-setup.md`).
- Nobody changes their own role or access. The team always keeps at least one active owner (checked in a transaction under an advisory lock).
- A deactivated member is locked out on the next request.

## Using it in another module

```ts
router.get("/orders", identity.authenticate, identity.requireStaff("orders:view"), controller.list);
```

## Tests

`pnpm test`: unit tests for permissions, team rules and the token verifier; integration tests (real PostgreSQL) for every route.
