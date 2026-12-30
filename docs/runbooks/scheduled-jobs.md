# Scheduled jobs

The API has no scheduler of its own: Render's free web service sleeps, so an external scheduler calls it. Jobs are plain HTTPS calls protected by a shared secret.

## Release expired stock reservations

- Endpoint: `POST /api/v1/jobs/expire-reservations`
- Header: `X-Cron-Secret: <value of CRON_SECRET>`
- Frequency: every 5 minutes. Time zone does not matter (deadlines are stored in UTC).
- Safe to repeat, and safe if two runs overlap: each reservation is released once. A missed run is caught up by the next one.
- Answer: `{ "data": { "expired": 3 } }` (the number of reservations released).

Even without the scheduler, expired holds are released for a variant when someone else tries to reserve it, so stock is never blocked for long. The scheduler keeps the stock figures accurate for the team and the storefront.

## Setting it up

1. Generate a long random value (at least 24 characters) and set it as `CRON_SECRET` in Render's environment. Never put it in the repository or in a chat.
2. In a scheduler such as cron-job.org (free), create a job: URL as above, method POST, every 5 minutes, header `X-Cron-Secret` with the same value.
3. Check the first run: the answer must be 200. 401 means the secret differs; 422 means `CRON_SECRET` is not set on the API.
