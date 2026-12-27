## What and why

<!-- One short paragraph: the problem and the approach. -->

## Module / scope

<!-- e.g. M03 Catalog -->

## Checklist

- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass locally
- [ ] New behaviour is covered by tests (business rules: unit; routes and database: integration)
- [ ] Amounts are integer XOF; prices, fees and totals are computed on the server
- [ ] No secret, token or personal data in code, logs or fixtures
- [ ] The module README and `docs/` are updated if routes or rules changed
- [ ] If `src/contract/` changed: the same change is made in `nevora-dashboard` and `nevora-web`
