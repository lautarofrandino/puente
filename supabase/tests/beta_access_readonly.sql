-- Catalog only. Run after phase9_readiness.sql. No application rows are read.
with expected(name) as (
  values ('connection_profiles'), ('puente_sessions'), ('puente_segments'),
    ('puente_preferences'), ('puente_connection_receipts'), ('puente_rooms'),
    ('puente_room_members'), ('puente_room_messages'), ('puente_room_tasks'),
    ('puente_shared_memories'), ('puente_projects')
), objects as (
  select name, to_regclass('public.' || name) as oid from expected
)
select o.name,
  coalesce(case when o.name = 'puente_projects'
    then c.relkind = 'v' and 'security_invoker=true' = any(c.reloptions)
    else c.relrowsecurity and exists (
      select 1 from pg_policy p where p.polrelid = o.oid
        and p.polpermissive and p.polcmd in ('r','*')
    ) end, false) as protected_read,
  coalesce(not has_any_column_privilege('anon', o.oid, 'SELECT, INSERT, UPDATE, REFERENCES')
    and not has_table_privilege('anon', o.oid, 'DELETE, TRUNCATE, TRIGGER'), false) as no_anon_access,
  coalesce(has_any_column_privilege('authenticated', o.oid, 'SELECT'), false) as authenticated_read
from objects o left join pg_class c on c.oid = o.oid
order by o.name;
