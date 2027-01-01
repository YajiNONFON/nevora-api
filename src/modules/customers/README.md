# Customers (M06)

Customer profiles, saved addresses, and the secure link between a guest and an account. Nothing here reads orders yet: order history
is added by orders (M07), which reads it through `canonicalId`.

## Two kinds of customer

- **Account**: the person signed in with Supabase. The row (`customers`) is created on the first call to `/account`, from the verified
  sign-in (id, e-mail, name). Signing up alone creates nothing here.
- **Guest**: a person who ordered without an account, known by name, phone and e-mail from the order. Orders (M07) call
  `findOrCreateGuest`, which matches **guests only**, by normalised phone number. A phone number that belongs to an account is
  never matched: typing a number does not give access to an account.

## Routes

| Route | Who | What |
| --- | --- | --- |
| `GET /account` | signed-in customer | profile and addresses (default address first) |
| `PATCH /account` | signed-in customer | `fullName`, `phone` (`null` removes it) |
| `DELETE /account` | signed-in customer | erase personal data (see below), 204 |
| `POST /account/addresses` | signed-in customer | add an address (max 10) |
| `PATCH /account/addresses/:addressId` | signed-in customer | change an address, or make it the default |
| `DELETE /account/addresses/:addressId` | signed-in customer | delete an address |
| `GET /customers` | `customers:view` | list real customers: `q` (name, e-mail, phone), `page`, `limit`, `sort` (`createdAt`, `fullName`) |
| `GET /customers/:customerId` | `customers:view` | one customer with addresses |

`customers:view` is held by the owner and the manager, not by the preparer. The team never sees the sign-in identifier.
Everything under `/account` works on the caller's own row only; another customer's address answers 404.

## Rules (domain/)

- **Phone**: one canonical form (`+22997000000`), whatever the way it is typed. 8 or 10 digits without a country code are taken as Beninese; other
  countries need `+` or `00`. Used for matching, so the same person is recognised.
- **Addresses**: up to 10. Exactly one default: the first address, or any saved with `isDefault: true`. The default cannot be switched off,
  only replaced by making another one the default; deleting the default gives it to the oldest remaining address. An address has a label,
  recipient, phone, city, neighbourhood, details and a landmark (the usual way to find a place in Benin).
- **Erasing** (`DELETE /account`): name, e-mail, phone and addresses are removed and the row is kept empty ("Client supprimé") so past orders
  keep a reference. The next sign-in starts a new empty profile. The Supabase account itself is separate.
- **Claiming a guest** (`claimGuest`): sets `mergedIntoId` on the guest so its orders show in the account's history, and gives the account the
  guest's phone if it had none. The caller must already have **proved** the guest is this person (secure tracking link of an order, or a code
  sent to the phone), never an e-mail or phone someone typed. Only an open guest can be claimed (no account, not merged, not erased), and only
  once. There is no route for it yet: orders (M07) add the proof.

## Concurrency

All changes lock the customer row (`SELECT … FOR UPDATE`, in id order). Guest creation also takes an advisory lock on the phone number, so
orders arriving together from the same new guest make one profile. A first sign-in made of several simultaneous requests makes one account row.

## Tests

`tests/customers.unit.test.ts` (phone, address rules, helpers) and `tests/customers.integration.test.ts` (HTTP + real database: ownership,
default address, the 10-address limit under load, erasing, team access and search, guests, claiming, simultaneous claims).
