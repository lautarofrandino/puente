// Disposable PostgreSQL only. Never accept a database URL or inherit PG* variables.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { reconciliation } from './reconcile.mjs';

const env = { PATH: process.env.PATH, LC_ALL: 'C', PGOPTIONS: '-c client_min_messages=warning' };
const read = path => readFileSync(new URL('../supabase/' + path, import.meta.url), 'utf8');
const repair = read('reconciliation/20261211_reconcile_puente.sql');
assert.equal(repair, reconciliation());
const diagnostic = read('tests/puente_remote_schema_diagnostic.sql').trim().slice(0, -1);
function run(bin, args, input, stderr = "inherit") {
  return execFileSync(bin, args, { env, input, encoding: 'utf8', stdio: ['pipe','pipe',stderr] }).trim();
}
for (const bin of ['initdb','pg_ctl','psql']) {
  try { console.log(run(bin, ['--version'])); }
  catch { console.error('Missing PostgreSQL binary: ' + bin); process.exit(1); }
}
const dir = mkdtempSync('/tmp/puente-pg-');
const data = dir + '/data';
function sql(db, input, stderr) {
  return run('psql', ['-X','-qAt','-v','ON_ERROR_STOP=1','-h',dir,'-U','postgres','-d',db], input, stderr);
}
function inventory(db) {
  return JSON.parse(sql(db, 'select json_agg(r) from (\n' + diagnostic + '\n) r;'));
}
function verify(db) {
  const rows = inventory(db);
  assert.ok(rows.length > 100);
  for (const {object_type: type, object_name: name, present, details} of rows) {
    if (type !== 'optional') assert.equal(present, true, name);
    if (type === 'function') {
      assert.equal(details.anon_execute, false, name);
      assert.equal(details.authenticated_execute, name.startsWith('public.'), name);
    }
    if (type === 'permissions') assert.equal(details.rls_enabled, true, name);
    if (type === 'column') assert.equal(details.anon_access, false, name);
    if (type === 'index') assert.equal(details.valid, true, name);
    if (type === 'trigger') assert.equal(details.enabled, true, name);
  }
  if (db === 'partial') {
    assert.equal(sql(db, "select body || '/' || kind from puente_room_tasks;"), 'existing/task');
    assert.equal(sql(db, "select name from puente_rooms;"), 'original');
  }
  return rows;
}
try {
  run('initdb', ['-D',data,'-U','postgres','--encoding=UTF8','--auth-local=trust','--auth-host=reject']);
  run('pg_ctl', ['-D',data,'-l',dir+'/log','-o',"-k " + dir + " -c listen_addresses='' -c wal_level=logical",'-w','start']);
  sql('postgres', 'create role anon; create role authenticated; create database fresh; create database partial;');
  for (const db of ['fresh','partial']) {
    console.log('Testing ' + db);
    sql(db, read('tests/local/bootstrap.sql'));
    if (db === 'partial') {
      for (const file of ['030000_puente','040000_build','050000_segments','060000_connect'])
        sql(db, read('migrations/20261211' + file + '.sql'));
      sql(db, read('tests/local/partial.sql'));
      const before = inventory(db);
      for (const name of ['puente_rooms.kind','puente_rooms.expires_at','puente_room_tasks.kind'])
        assert.equal(before.find(r => r.object_name === 'public.' + name)?.present, !name.includes('tasks'), name);
    }
    sql(db, repair);
    const first = verify(db);
    sql(db, repair);
    assert.deepEqual(verify(db), first);
    for (const test of ['connection_acceptance','puente_connection_consent','puente_guest_connections',
      'puente_conversation_checkpoints','puente_remote_checkpoints']) {
      console.log(db + ' / ' + test);
      const guest = /guest|checkpoints/.test(test);
      sql(db, 'update auth.users set is_anonymous = ' + guest + ';');
      sql(db, read('tests/' + test + '.sql'));
    }
    sql(db, read('tests/local/voice.sql'));
    sql(db, 'update auth.users set is_anonymous=false;');
    sql(db, read('migrations/20261212010000_build.sql'));
    sql(db, read('migrations/20261212010000_build.sql'));
    sql(db, read('tests/local/build.sql'));
    if (db === 'fresh') {
      sql(db, read('migrations/20261212020000_guest_teams.sql'));
      const checks = sql(db, read('tests/phase9_readiness.sql')).split('\n');
      assert.equal(checks.length, 10);
      for (const row of checks) assert.ok(row.endsWith('|t'), row);
      const access = sql(db, read('tests/beta_access_readonly.sql')).split('\n');
      assert.equal(access.length, 11);
      for (const row of access) assert.ok(row.endsWith('|t|t|t'), row);
      sql(db, 'update auth.users set is_anonymous=true;');
      sql(db, read('tests/local/phase9_guest.sql'));
      console.log('PASS Guest Teams / three synthetic identities');
    }
    if (db === 'partial') {
      console.log('Testing rollback on incompatible task default');
      sql(db, "alter table puente_room_tasks alter column kind set default 'idea'; revoke insert(kind) on puente_room_tasks from authenticated;");
      const drift = inventory(db);
      assert.throws(() => sql(db, repair, 'pipe'), error =>
        error.stderr?.includes('Review task kind, defaults and column grants'));
      assert.deepEqual(inventory(db), drift);
    }
  }
} finally {
  if (existsSync(data + '/postmaster.pid'))
    run('pg_ctl', ['-D',data,'-m','fast','-w','stop']);
  rmSync(dir, {recursive:true, force:true});
}
console.log('PASS Puente PostgreSQL (fresh + partial + replay)');
