# Health

Liveness and readiness probes. No business logic.

| Route | Meaning |
| --- | --- |
| `GET /api/v1/health` | The process is running. Always 200. Returns the build commit and uptime. |
| `GET /api/v1/ready` | Every registered dependency answers (database from M01 on). 200 when all are up, 503 otherwise. |

Dependencies register a `ReadinessCheck` in `createApp({ readiness })`.
