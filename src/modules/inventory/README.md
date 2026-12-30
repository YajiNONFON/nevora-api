# M04 Inventory

Stock of each variant, reservations, alert thresholds and the history of every change. Depends on M02 and M03.

## Owns

- Stock per variant: `onHand` (units physically there, reserved ones included), `reserved` (held for orders), `available = onHand - reserved`.
- Movements: every change is a row that is never edited or deleted. Types: `entry`, `sale`, `reservation`, `release`, `adjustment`, `return`, `loss`.
- Reservations with a deadline, and their automatic expiry.
- Alert thresholds (`level`: `out`, `low`, `ok`).
- What the storefront may know about availability.

Not here: prices and costs (M03), the order itself (M07), supplies and landed-cost average (M12 will call the catalogue).

## Structure

```
inventory.module.ts        composition
inventory.routes.ts        route declarations
inventory.controller.ts    HTTP only (and the scheduler secret check)
inventory.service.ts       use cases and transactions
inventory.repository.ts    SQL and row locks; no rule
inventory.dto.ts           Zod input schemas and output shapes
inventory.types.ts         API views
domain/
  inventory.entity.ts          InventoryItem, Reservation, availableOf, levelOf
  inventory.rules.ts           all-or-nothing check, invariants, manual movements
  reservation.state-machine.ts active → released | expired | converted
  inventory.errors.ts          business errors
tests/
  inventory.unit.test.ts, inventory.integration.test.ts, inventory.fixtures.ts
```

## Routes (`/api/v1`)

| Method and path | Who | Purpose |
| --- | --- | --- |
| `GET /catalog/availability?variantIds=a,b` | public | `inStock` and `available` (capped at 10) of variants that can be bought. Cached 15 s |
| `GET /stock` | `stock:edit` | variants with their stock. Query: `q`, `productId`, `alert=true` (out or under threshold), `page`, `limit` |
| `GET /stock/:variantId` | `stock:edit` | one variant |
| `PATCH /stock/:variantId` | `stock:edit` | `{ "threshold": 5 }` |
| `GET /stock/:variantId/movements` | `stock:edit` | history, newest first |
| `POST /stock/:variantId/movements` | `stock:edit` | `entry`, `return` (`quantity`), `loss` (`quantity`, `reason` required), `adjustment` (`newQuantity` counted on the shelf, `reason` required) |
| `POST /jobs/expire-reservations` | scheduler | header `X-Cron-Secret`; see `docs/runbooks/scheduled-jobs.md` |

A person cannot record a sale, a reservation or a release by hand: those come from orders.

## Interface for other modules

```ts
await inventory.service.reserve({ reference: order.number, lines: [{ variantId, quantity }], expiresAt });
await inventory.service.convertToSale(order.number); // paid or handed over
await inventory.service.release(order.number);       // cancelled or not paid
await inventory.service.expireDue();                 // normally run by the scheduler
```

The hold duration comes from the store settings (`stockHoldMinutes`, 30 by default, 10 to 120); the caller computes `expiresAt`.

## Rules

- Stock is never negative and never promised beyond what is on hand (`reserved <= onHand`). The database repeats this as CHECK constraints.
- `reserve` is all or nothing: if one variant is short, nothing is reserved and every shortage is reported (`422`, `details.shortages`). Two shoppers can never reserve the same last unit: rows are locked in id order, so simultaneous orders cannot deadlock.
- One reference can be reserved once (`409` otherwise): retrying an order creation must reuse the first reservation.
- A reservation is settled once (`released`, `expired` or `converted`) and then final. `release` and `convertToSale` called again do nothing. A hold past its deadline cannot become a sale: it must be reserved again, because its units may already be re-sold.
- Expiry is idempotent and safe to run in parallel. It also runs, for the variants concerned, before every new reservation, so stock never stays blocked if the scheduler is late.
- Units reserved for an order cannot be removed by a loss or an adjustment.
- The history always adds up: the sum of `delta` is `onHand`, the sum of `reservedDelta` is `reserved`.
- Variants with stock history are never deleted (foreign keys); products are archived instead.
- The storefront never sees `onHand`, `reserved` or the threshold: only `inStock` and a number capped at 10.

## Time zone and scheduling

Deadlines are stored in UTC. The scheduler calls `POST /jobs/expire-reservations` every 5 minutes. A lock is not needed: running it twice is harmless. If a run is missed, the next one catches up.
