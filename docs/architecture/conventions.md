# API conventions

## URLs and versions

All routes live under `/api/v1`. A breaking change creates `/api/v2`; it never changes `/api/v1`.

## Success responses

```json
{ "data": { } }
{ "data": [ ], "meta": { "page": 1, "limit": 20, "total": 45, "totalPages": 3 } }
```

## Error responses

Every error has the same shape. `code` is stable and meant for programs; `message` is French and safe to show.

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Certaines informations sont invalides.", "details": { "fields": { "quantity": "…" } }, "requestId": "…" } }
```

| code | HTTP | meaning |
| --- | --- | --- |
| `VALIDATION_ERROR` | 400 | input is malformed (`details.fields` lists each field) |
| `UNAUTHENTICATED` | 401 | no valid session |
| `FORBIDDEN` | 403 | signed in but not allowed |
| `NOT_FOUND` | 404 | unknown route or resource |
| `CONFLICT` | 409 | duplicate or concurrent change |
| `PAYLOAD_TOO_LARGE` | 413 | body over 100 kB |
| `BUSINESS_RULE` | 422 | well-formed request that breaks a rule (stock, state machine, minimum…) |
| `RATE_LIMITED` | 429 | too many requests |
| `INTERNAL_ERROR` | 500 | a bug; the real cause is only in the logs |

Unexpected errors are never described to the client. The `requestId` in the body (and the `X-Request-Id` header) finds the log line.

## Lists

`?page=1&limit=20` (limit at most 100) and `?sort=-createdAt`. Sort fields are an explicit allow-list per route.

## Money, dates, ids

- Amounts are integer francs (XOF), never floats.
- Dates exchanged with the shop screens use local time `YYYY-MM-DDTHH:mm` (Africa/Porto-Novo), as in `src/contract`. Timestamps stored in the database are UTC.
- Sensitive writes accept an `Idempotency-Key` header.

## Layers

Controller (HTTP only) → service (use case, transaction) → repository (Prisma). Pure business rules and state machines live in `domain/` and have unit tests.
