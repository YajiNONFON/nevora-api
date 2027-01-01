# Modules and order of delivery

NEVORA is a modular monolith: one deployable API, modules separated by responsibility.
Modules are built one after the other. A module starts only when the ones it depends on are merged.

| ID | Module | Depends on | Status |
| --- | --- | --- | --- |
| M00 | Foundation: config, errors, logger, validation, pagination, safe helpers | none | done |
| M01 | Identity and access: Supabase JWT, roles, permissions | M00 | done |
| M02 | Store settings: identity, regional, journeys, payment methods and accounts | M01 | done |
| M03 | Catalog: categories, products, variants, photos, publication | M02 | done |
| M04 | Inventory: stock, reservations, movements, alerts | M02, M03 | done |
| M05 | Cart and checkout | M02 to M04 | done |
| M06 | Customers | M01, M02 | in review |
| M07 | Orders | M02 to M06 | |
| M08 | Payments | M07 | |
| M09 | Delivery and pickup | M07, M08 | |
| M10 | Promotions | M02, M03, M05 | |
| M11 | Notifications | M07 to M09 | |
| M12 | Analytics and finance | M03 to M11 | |
| M13 | Storefront and SEO settings | M02, M03 | |
| M14 | Audit and operations | M00 and module events | |
