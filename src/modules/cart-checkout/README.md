# Cart and checkout (M05)

Checks a cart and prices it from the server's own data. The browser keeps the guest cart locally (PRD); this module is what
the cart is checked against before an order exists.

## What it does

- `POST /api/v1/checkout/quote` (public, no sign-in): body `{ lines: [{ variantId, quantity, expectedUnitPrice? }] }`.
  Answers 200 with every line priced, the problems of each line, the totals and `orderable`.
- `CartCheckoutService.prepare(lines)`: the same check, but it throws `CartNotOrderableError` (422 BUSINESS_RULE, with the lines to fix)
  when anything is wrong. Orders (M07) call it first, then reserve stock (`inventory.reserve`) and write the order.

## Rules (domain/cart.rules.ts)

- The price is the variant price, or the product price when the variant has none. The price sent by the browser is **never used**:
  `expectedUnitPrice` is only compared, and a difference gives the `price_changed` issue with the new price.
- The same variant twice is one line (quantities add up). Between 1 and 50 lines, at most 100 units per article.
- Only a variant that is active, in an active product (status `active`) and an active category can be bought. Anything else is
  `unavailable`, and nothing about it (name, price) is shown.
- Stock is what can still be sold: on hand minus held, expired holds not counted. `out_of_stock` (0 left) or `not_enough_stock` (with `available`).
- Issue codes: `unavailable`, `out_of_stock`, `not_enough_stock`, `max_quantity`, `price_changed`.

## Anti-bot

The `company` field is a honeypot (shared helper `shared/http/honeypot.ts`): hidden on the storefront form, ignored by autofill.
When it is filled, the request is refused with a generic 400 before any work. The global rate limit applies too.

## Not here yet

- Delivery fee and discount: totals only hold `subtotal` and `total` (= subtotal) until delivery (M09) and promotions (M10) add their lines.
- Creating the order, the stock hold and customer data: orders (M07) and customers (M06).
- A cart saved on the server for signed-in customers and the merge after sign-in: needs customers (M06), planned with them.

## Tests

`tests/cart-checkout.unit.test.ts` (pure rules) and `tests/cart-checkout.integration.test.ts` (HTTP + real database: stock, held and expired stock,
unsellable products, price change, malformed carts, honeypot, `prepare`).
