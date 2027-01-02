
## Server tasks (track s)

- You are the only agent using Docker and the local Supabase stack (`npm run stack:up`, safe to repeat; it writes .env.stack in your checkout). Leave it running when you finish. `stack:up` alone does not reapply an edited migration to a running database; `npm run test:server` resets and reapplies.
- The gate for your task is: `npm run lint && npm test && npm run build && npm run test:server`, all passing with pristine output.
- Earlier tasks of this track are already committed in your checkout: read their migrations (supabase/migrations/20270103*.sql) and tests first, and the conventions in server-tests/ (helpers.ts, fixtures.ts, party.ts).
- Migrations 20270101* and 20270102* are live and are never edited. Your file(s) must apply on top of a database that already holds real players, games, parties and 20,000 locations: no assumption of empty tables, new columns nullable or defaulted, every changed function by `create or replace` with the same signature starting from its latest definition. While your own Phase 4 file is unreleased you may edit it in place; do not edit another task's 20270103 file except to fix a defect you can show, and say so in your report.
- On the hosted platform `postgres` is not a superuser: no `alter role`, nothing created in `auth` or `realtime` except policies on `realtime.messages` (as Phase 3 did). pg_cron jobs are scheduled as Phase 3's are (`cron.schedule` inside a guarded block).
- Every function that broadcasts has a test that asserts on `realtime.messages`. Identity comes only from `app.uid()`. Failures go through `app.fail(code)`.
- Concurrency claims in your task (two enqueues at once, two likes at once, a guess as the deadline passes) need a test that really runs two connections, as server-tests already do for party play.
