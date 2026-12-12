# PUENTE · Supabase schema reconciliation

## Audit

The 17 files under `supabase/migrations` are an ordered migration chain, not 17 independent scripts. The reconciliation file combines the canonical definitions in that order and wraps them in one transaction. Re-running it is supported: tables/indexes/columns use `IF NOT EXISTS`, RPCs use `CREATE OR REPLACE`, and policies/triggers are replaced by name. It does not drop tables, truncate data, turn off RLS, grant service-role access, schedule row deletion, or alter existing cron jobs. Expired-room authorization still checks `expires_at`; cleanup scheduling is deliberately left unchanged to preserve data.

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

## Procedure (staging only)

1. Open Supabase Dashboard → the **staging project** → SQL Editor.
2. Run `supabase/tests/puente_remote_schema_diagnostic.sql`. It only reads catalogs. Save its output and confirm the project ref matches the intended staging project before proceeding.
3. The single result lists missing objects first (`present = false`). Review `details` for column types, index validity, trigger status, RLS and grants. For permissions rows, `present` only indicates that the table exists. The optional cleanup inventory has a null status. Do not apply the reconciliation to production.
4. From the repository root, copy the one reconciliation file and paste/run it in that staging SQL Editor:

   ```zsh
   pbcopy < supabase/reconciliation/20261211_reconcile_puente.sql
   ```

5. Run the diagnostic again. Expected: all listed objects present; RLS enabled on private public-schema tables; anonymous table writes remain unavailable; review public RPC grants separately from internal `puente_private` helpers; room messages/tasks belong to `supabase_realtime` where the publication exists.
6. Run the existing rollback-based acceptance scripts `supabase/tests/connection_acceptance.sql`, `supabase/tests/puente_guest_connections.sql`, and `supabase/tests/puente_remote_checkpoints.sql` in staging. They require the SQL Editor role to impersonate test identities as their scripts specify. A catalog inventory cannot prove actual Auth behavior, invitation lifecycle, translation, OpenAI voice, or two-device transport.

The read-only diagnostic plus one transaction avoids guessing which migration markers were applied: actual schema catalogs are authoritative because SQL may have been pasted manually without updating `supabase_migrations.schema_migrations`. The reconciliation does not transform existing column types or constraints. If the diagnostic reveals a same-named column with an incompatible type or a malformed primary/foreign key, stop and inspect that specific data before attempting a cast or constraint change.

## Validation boundary

No Supabase project was contacted or modified while preparing these files. The local CLI could not start in this sandbox because it attempted to write telemetry under `~/.supabase`, which is outside the writable workspace. No PostgreSQL server/Docker runtime is available here to execute the SQL. Thus SQL syntax and runtime behavior still need confirmation in staging; do not interpret the generated file as remotely applied or as proof of successful room, invitation, translation, voice, or memory flows.
