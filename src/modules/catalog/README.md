# M03 Catalog

Categories, products, variants, photos, prices and publication. Depends on M02.

## Owns

- Categories (name, slug, order, active).
- Products: name, slug, descriptor, description, category, selling price, crossed-out price, private cost, badges, photos, status.
- Variants: what is actually sold. Every product has at least one (a product without options has one labelled "Standard"). Unique SKU, optional own price.
- Publication: the product life cycle (`domain/product.state-machine.ts`) and what is needed to be on sale.
- The public catalogue the storefront reads.

Not here: the photo files themselves (Cloudinary); stock levels and movements (M04), landed-cost recalculation from supplies (M04/M12 will call this module), promotions and coupons (M10), SEO content (M13).

## Structure

```
catalog.module.ts        composition
catalog.routes.ts        route declarations
catalog.controller.ts    HTTP only
catalog.service.ts       use cases and transactions
catalog.repository.ts    Prisma access and row locks; no rule
catalog.dto.ts           Zod input schemas and output shapes
catalog.types.ts         API views
catalog.mappers.ts       entity → team view / public view
catalog.uploads.ts       Cloudinary upload signature
domain/
  catalog.entity.ts           Category, Product, Variant, variantPrice
  catalog.rules.ts            slugs, pricing, SKUs, image hosts, publication requirements
  product.state-machine.ts    draft / active / archived
  catalog.errors.ts           business errors
tests/
  catalog.unit.test.ts, catalog.integration.test.ts, catalog.fixtures.ts
```

## Routes (`/api/v1`)

Public (cached 60 s):

| Method and path | Purpose |
| --- | --- |
| `GET /catalog/categories` | active categories |
| `GET /catalog/products` | products on sale. Query: `category` (slug), `q`, `sort` (`publishedAt`, `name`, `price`; prefix `-` to reverse), `page`, `limit` |
| `GET /catalog/products/:slug` | one product on sale |

Team, all need `catalog:edit` (owner and manager):

| Method and path | Purpose |
| --- | --- |
| `GET/POST /categories`, `PATCH/DELETE /categories/:id` | manage categories |
| `GET /products` | list. Query: `status`, `categoryId`, `q`, `sort` (`createdAt`, `updatedAt`, `name`, `price`), `page`, `limit` |
| `POST /products` | create (always as a draft) with its variants and photos |
| `GET /products/:id`, `PATCH /products/:id` | read, edit (send only what changes; `images` replaces the whole list, first is the cover) |
| `POST /uploads/signature` | signature to upload a photo straight to Cloudinary |
| `POST /products/:id/status` | `{ "status": "active" \| "draft" \| "archived" }` |
| `POST /products/:id/variants`, `PATCH /products/:id/variants/:variantId` | add a variant; change label, price, order or switch it off |

## Rules

- Amounts are integer XOF. A crossed-out price is strictly higher than the selling price. Cost is never negative. The database repeats these checks.
- Only `active` products in an active category can be bought. Allowed moves: draft → active or archived; active → draft or archived; archived → draft. An archived product never goes straight back on sale.
- To be on sale: at least one photo, one active variant and an active category. These stay true while it is on sale (no removing the last photo, switching off the last variant, or moving it to a deactivated category).
- A category cannot be deactivated while it holds products on sale, nor deleted while it holds any product (archive instead; history is kept). These checks are made under row locks, so they hold even when two people act at the same moment.
- Slugs are generated from the name (no accents) and made unique (`-2`, `-3`…); a chosen slug that is taken is refused with 409. Two simultaneous creations with the same name get different slugs.
- SKUs are upper case, unique in the whole installation and never change.
- Photos live on Cloudinary; the database keeps only their addresses. An address is accepted only if it is `https://res.cloudinary.com/<our cloud>/…` or on a host listed in `IMAGE_HOSTS`. Uploads are signed (see `POST /uploads/signature`): the dashboard sends the file straight to Cloudinary, never through the API. See `docs/runbooks/cloudinary-setup.md`.
- The storefront view is built field by field: no cost, SKU, status or switched-off variant.
- Price and cost changes are logged with who made them; the full audit trail comes with M14.
- Products are never deleted: archive them. Orders (M07) keep their own snapshot of name, SKU, variant and price.

## Using it in another module

```ts
const product = await catalog.service.getPublicProduct(slug);
```
Inventory (M04) attaches stock to `variants[].id`; checkout (M05) prices lines from `variants[].price`.
