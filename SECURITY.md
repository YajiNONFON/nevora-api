# Security policy

## Reporting a vulnerability

Please do not open a public issue. Email the maintainer (see the GitHub profile of the repository owner) with a description, the steps to reproduce and the impact. You will get an answer within a few days.

## Principles this project follows

- The API is the only authority on prices, discounts, fees, stock and payment status. Clients are never trusted.
- Every input is validated at the HTTP border (Zod). Every output goes through an explicit response shape.
- Secrets live in environment variables, never in the repository. `.env` is git-ignored; only `.env.example` is committed.
- Logs redact credentials and never contain full phone numbers or tokens.
- Webhooks are authenticated, de-duplicated and idempotent. A customer's statement or screenshot never confirms a payment.
