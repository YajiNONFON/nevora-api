# Shared data contract

`types.ts` and `status.ts` in this folder are the single description of the shop's data.
They are copied **unchanged** into `nevora-web` (`src/contract`) and become the base of `nevora-api` (DTOs and database schema).
Never edit the copy in one repository only: change it here, then copy it to the other repositories in the same pull request.

Rules every app follows
- Money is an integer in XOF. Dates are local (Africa/Porto-Novo): `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm`.
- Prices and fees are copied into an order when it is placed and never change afterwards.
- Private product fields (`cost`, `stock`, `threshold`, `sold`) are never sent to the storefront by the API.
