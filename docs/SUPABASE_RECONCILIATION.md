# PUENTE · Supabase schema reconciliation

## Audit

The 17 files under `supabase/migrations` are an ordered migration chain, not 17 independent scripts. The reconciliation file combines the canonical definitions in that order and wraps them in one transaction. The intended replay behavior still needs PostgreSQL verification. tables/indexes/columns use `IF NOT EXISTS`, RPCs use `CREATE OR REPLACE`, and policies/triggers are replaced by name. It does not drop tables, truncate data, turn off RLS, grant service-role access, schedule row deletion, or alter existing cron jobs. Expired-room authorization still checks `expires_at`; cleanup scheduling is deliberately left unchanged to preserve data.

| Migration | Depends on | Reconciles |
| --- | --- | --- |
| 030000 | Supabase Auth | Personal sessions, private rate-limit base, AI quota RPC |
| 040000 | 030000, Auth | Rooms/members/messages/tasks, RLS, initial room RPCs and Realtime publication |
| 050000 | 030000 | Session segments and save-session RPC |
| 060000 | 040000 | `puente_rooms.kind`, connection RPCs, two-person room cap |
| 070000 | 040000 | Task `kind` (`task`/`idea`) |
| 080000 | 030000 | Per-user/guest AI burst limits and final AI quota implementation at this point |
| 090000 | 040000, 050000, 060000 | Message channel/speaker, session category/context, room-memory RPC, presence RLS |
| 100000 | 060000, Auth | `connection_permanent_user()`, profiles, invitation table/RPCs, membership override |
| 110000 | 070000, 090000, 100000 | Session moments, decision task flag, room/event memory functions |
| 120000 | 100000 | Shared room memories, member list/removal RPCs |
| 130000 | 100000 | Preferences with permanent-account RLS |
| 140000 | 100000, 090000 | Per-message memory consent, receipts, private save RPCs |
| 150000 | 040000, 090000, 100000, 120000, 140000 | Expiring anonymous connections, invites, participant cap, budgets, temporary messaging policies and cleanup |
| 160000 | 030000, 080000 | Final AI quota including `speech` and `conversation_audio` |
| 170000 | 160000 | Voice quota RPC |
| 180000 | 030000, 050000, 090000 | Progressive personal conversation checkpoints |
| 190000 | 090000, 100000, 140000, 180000 | Consent-checked private conversation checkpoints |

The reported errors correspond directly to skipped/out-of-order dependencies: `room.kind` is 060000; task `kind` is 070000; `connection_permanent_user()` is 100000; shared memory is 120000; temporary-room fields/RPCs are 150000. PGRST202 must be mapped to the named RPC using the diagnostic's function inventory; the UI errors alone do not establish which RPC is missing. The full ordered reconciliation restores all RPC signatures used by the current client.

## Local verification first

In Ghostty, from ~/Developer/puente, run `node scripts/test-postgres.mjs` with initdb, pg_ctl and psql from the same PostgreSQL installation on PATH. For Homebrew PostgreSQL 17, use `PATH="$(brew --prefix postgresql@17)/bin:$PATH" node scripts/test-postgres.mjs`. No running service is needed. The script creates a disposable cluster with a private Unix socket and no TCP listener. It ignores database environment variables. It uses SQL fixtures for auth.users, JWT helpers and the Realtime catalog. These fixtures do not exercise hosted Auth, PostgREST or network delivery.

Expected final line is `PASS Puente PostgreSQL (fresh + partial + replay)`. Stop on any error. The test checks a clean install, the reported partial state with existing data, replay, inventory, permissions, five rollback suites, voice quotas and rollback on an incompatible default. Never paste tests/local into a hosted project.

## Procedure for a confirmed development project only

Stop until the owner identifies development and production. If puente-global serves production or its purpose is unknown, do not apply the repair there. A separate staging project has not been confirmed. In the steps below, staging means an explicitly confirmed test target. Use a new query for each script. Record the project and ensure a recoverable backup before any hosted change. Stop after the first diagnostic for review.


1. Open Supabase Dashboard → the **staging project** → SQL Editor.
2. Run `supabase/tests/puente_remote_schema_diagnostic.sql`. It only reads catalogs. Save its output and confirm the project ref matches the intended staging project before proceeding.
3. The single result lists missing objects first (`present = false`). Review `details` for column types, index validity, trigger status, RLS and grants. For permissions rows, `present` only indicates that the table exists. The optional cleanup inventory has a null status. Do not apply the reconciliation to production.
4. After reviewing the target, backup, unexpected policies, constraints, column grants and schema differences, stop on any incompatibility. From the repository root, copy the one reconciliation file and paste/run it in that staging SQL Editor:

   ```zsh
   pbcopy < supabase/reconciliation/20261211_reconcile_puente.sql
   ```

5. Run the diagnostic again. Expected: all listed objects present; RLS enabled on private public-schema tables; anonymous table writes remain unavailable; review public RPC grants separately from internal `puente_private` helpers; room messages/tasks belong to `supabase_realtime` where the publication exists.
6. Run the existing rollback-based acceptance scripts `supabase/tests/connection_acceptance.sql`, `supabase/tests/puente_guest_connections.sql`, and `supabase/tests/puente_remote_checkpoints.sql` in staging. They require the SQL Editor role to impersonate test identities as their scripts specify. A catalog inventory cannot prove actual Auth behavior, invitation lifecycle, translation, OpenAI voice, or two-device transport.

The read-only diagnostic plus one transaction avoids guessing which migration markers were applied: actual schema catalogs are authoritative because SQL may have been pasted manually without updating `supabase_migrations.schema_migrations`. The reconciliation does not transform existing column types or constraints. If the diagnostic reveals a same-named column with an incompatible type or a malformed primary/foreign key, stop and inspect that specific data before attempting a cast or constraint change.

## Reproduction and future migrations

Use `node scripts/reconcile.mjs > /tmp/puente-review.sql` then `diff -u supabase/reconciliation/20261211_reconcile_puente.sql /tmp/puente-review.sql`. Expect no differences. The generator pins the excluded cron block by hash. The general db:sql command includes scheduled deletion and is unsuitable for repair. Do not run both. The repair limits lock waits to five seconds, checks the task default and key privileges, and requests PostgREST schema reload on commit. A notification cannot fix a wrong signature or project.

Keep applied migrations immutable. Add an ordered migration, review dependencies and grants, update the expected inventory and tests, then explicitly review generator scope before changing the 17-file limit. Compare the resulting SQL and run both fresh and partial tests. Log the target, commit and before/after results. Manual repair does not synchronize migration history. Compare catalogs and migration history before any future CLI push. Never mark the omitted cron job as applied by inference.

After repair run all five rollback suites with matching test users, including puente_connection_consent.sql and puente_conversation_checkpoints.sql. Use separate test accounts for temporary and permanent flows. Check voice quota diagnostics separately. Verify PostgREST with actual client calls, including RPC argument names, and Realtime with two independent clients. Stop on missing objects, unexpected grants, disabled RLS, an invalid index or a disabled trigger. No hosted SQL has been applied or validated in this session.
