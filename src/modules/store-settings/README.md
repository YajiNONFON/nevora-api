# M02 Store settings

The configuration of the one shop. Depends on M01 (who may change it).

## Owns

- Shop identity: name, tagline, description, contact (e-mail, phone, WhatsApp, address), logo URL, main colour, custom domain.
- Regional settings: time zone (dates are stored in UTC and shown in this zone). Currency (XOF) and locale (fr-BJ) are fixed by the product and returned read-only.
- Checkout journeys (prepaid, pickup, pay on delivery), pickup rules (hold time, when to pay, deposit %), the "confirm without fee" exception.
- Payment methods (MTN MoMo, Moov Money, cash) and the Mobile Money accounts customers pay to.
- Target margin.
- How long stock stays reserved for an unpaid order (`stockHoldMinutes`, 30 by default, 10 to 120). The checkout module uses it to compute the reservation deadline (M04).

Not here: delivery zones, fees, pickup points and couriers. They are M09's. The contract's `ShopSettings` holds all of them because the demo front-ends keep one object; the API splits them by module.

Field names follow the shared contract (`checkoutModes`, `pickup`, `paymentMethods`, `paymentAccounts`, `targetMargin`, `confirmWithoutFee`).

## Structure

```
settings.module.ts        composition
settings.routes.ts        route declarations
settings.controller.ts    HTTP only
settings.service.ts       use cases (read, update in a transaction)
settings.repository.ts    Prisma access, the single row and its lock; no rule
settings.dto.ts           Zod input schema (strict, partial) and output shapes
settings.types.ts         API views
settings.mappers.ts       entity → public view / team view
domain/
  settings.entity.ts      StoreSettings, SettingsPatch, applyPatch
  settings.rules.ts       consistency rules, readiness, payment-account change detection
  settings.errors.ts      business errors
tests/
  settings.unit.test.ts, settings.integration.test.ts, settings.fixtures.ts
```

No state machine and no events: this module has neither.

## Routes (`/api/v1`)

| Method and path | Who | Purpose |
| --- | --- | --- |
| `GET /store` | public | what the storefront may know (identity, regional, journeys, pickup rules, payment methods). Cached 60 s. |
| `GET /settings` | `settings:edit` | everything, plus `readiness` (what is missing before customers can order) |
| `PATCH /settings` | `settings:edit` | partial update; send only the sections and fields that change |

Responses use `{ data }`. `PATCH` takes nested partial objects, for example `{ "pickup": { "depositPercent": 25 } }`. Unknown fields are refused (400). `null` clears `whatsapp`, `logoUrl` and `domain`.

## Rules

- One row, `id = 1` (CHECK in the database). The first read creates it with defaults: a fresh shop has every journey and method off, so nothing can be ordered until the owner sets it up (`readiness` says what is missing).
- A Mobile Money method can only be on when its number and holder are filled in.
- A pickup journey must offer at least one moment to pay (now or at pickup).
- A journey that takes an online payment (prepaid, pay on delivery, pickup paid online) needs MTN MoMo or Moov Money on.
- The rules are checked on the combined result of the change, so a request cannot leave the shop in a contradictory state, and a refused request saves nothing.
- Only a caller with `settings:payment-accounts` (the owner) can change a receiving number or holder: that is where customers' money goes. Managers can do everything else here.
- Changes run in a transaction that locks the row: two people saving at the same time never overwrite each other, and the rules see the latest state.
- The public view never contains the payment accounts, the margin or internal switches. Customers get the account to pay to with their order (M05/M08).
- `updatedById` records who changed the settings last (full history comes with M14).

## Using it in another module

```ts
const shop = await settings.service.getForTeam(); // or getPublic()
```
