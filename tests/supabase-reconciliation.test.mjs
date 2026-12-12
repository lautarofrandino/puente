import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const migrationsDir = new URL('../supabase/migrations/', import.meta.url);
const reconciliation = readFileSync(new URL('../supabase/reconciliation/20261211_reconcile_puente.sql', import.meta.url), 'utf8');
const diagnostic = readFileSync(new URL('../supabase/tests/puente_remote_schema_diagnostic.sql', import.meta.url), 'utf8');

test('reconciliation covers all 17 migrations in order', () => {
  const migrations = readdirSync(migrationsDir).filter((file) => file.startsWith('20261211') && file.endsWith('.sql')).sort();
  assert.equal(migrations.length, 17);
  const included = [...reconciliation.matchAll(/^-- ===== (.+\.sql) =====$/gm)].map((match) => match[1]);
  assert.deepEqual(included, migrations);
});

test('reconciliation is repeatable and preserves data/security boundaries', () => {
  assert.match(reconciliation, /^begin;/m);
  assert.match(reconciliation, /^commit;\s*$/m);
  assert.match(reconciliation, /create table if not exists/);
  assert.match(reconciliation, /create or replace function/);
  assert.doesNotMatch(reconciliation.replace(/'(?:DELETE, )?TRUNCATE'/g, ""), /\bdrop\s+table\b|\btruncate\b|disable\s+row\s+level\s+security|grant\s+[^;]*service_role/i);
  assert.match(reconciliation, /puente_create_temporary_connection/);
  assert.match(reconciliation, /puente_checkpoint_private_conversation/);
  assert.match(reconciliation, /puente_consume_voice/);
});

test('diagnostic inventories reported missing objects and only reads catalogs', () => {
  for (const fragment of [
    "('public','puente_rooms','kind'", "('public','puente_room_tasks','kind'",
    'public.connection_permanent_user()', 'public.puente_shared_memories',
    'authenticated_execute', 'rls_enabled', 'in_realtime_publication',
  ]) assert.ok(diagnostic.includes(fragment), `missing diagnostic item: ${fragment}`);
  assert.doesNotMatch(diagnostic, /^\s*(insert|update|delete|alter|create|drop|truncate|grant|revoke)\b/im);
});

test('one diagnostic result covers every function signature and trigger in reconciliation', () => {
  const sql = diagnostic.replace(/--.*$/gm, '').trim();
  assert.equal(sql.split(';').length, 2);
  assert.ok(sql.endsWith(';'));
  for (const [, name, args] of reconciliation.matchAll(/create or replace function ([\w.]+)\(([^)]*)\)/gi)) {
    const types = args.split(',').map(arg => arg.trim().replace(/^\w+\s+/, '')).join(',');
    const signature = name + '(' + types + ')';
    assert.ok(sql.includes("'" + signature + "'"), signature);
  }
  for (const [, name] of reconciliation.matchAll(/create trigger (\w+)/gi)) {
    assert.ok(sql.includes("'" + name + "'"), name);
  }
});

import { reconciliation as generate } from '../scripts/reconcile.mjs';

test('reviewed repair is reproducible and excludes scheduled cleanup', () => {
  assert.equal(generate(), reconciliation);
  assert.doesNotMatch(reconciliation, /cron\.schedule|create extension|grant .* on schema cron/i);
  assert.equal(reconciliation.match(/^(?:begin|commit);/gmi).length, 2);
  assert.match(reconciliation, /notify pgrst, 'reload schema';\s*commit;\s*$/);
  assert.match(diagnostic, /table_schema as schema_name/i);
});

test('inventory tracks declared tables, columns, indexes and policies', () => {
  for (const [, schema, table, body] of reconciliation.matchAll(/create table if not exists (\w+)\.(\w+) \(\n([\s\S]*?)\n\);/gi)) {
    assert.ok(diagnostic.includes("('" + schema + "','" + table + "','2026"), table);
    for (const [, column] of body.matchAll(/^  (?!primary |check )(\w+) /gmi))
      assert.ok(diagnostic.includes("'" + table + "','" + column + "'"), table + '.' + column);
    assert.ok(diagnostic.includes(schema + '.' + table + '_pkey'), table);
  }
  for (const [, table, column] of reconciliation.matchAll(/alter table \w+\.(\w+) add column if not exists (\w+)/gi))
    assert.ok(diagnostic.includes("'" + table + "','" + column + "'"), column);
  for (const [, name] of reconciliation.matchAll(/create (?:index if not exists|policy) (\w+)/gi))
    assert.ok(diagnostic.includes(name), name);
});
