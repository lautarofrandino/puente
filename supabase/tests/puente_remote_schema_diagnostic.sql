-- PUENTE catalog inventory. Read-only; run first in the intended STAGING project.
-- This script does not inspect application rows or change schema/data/permissions.

select object_type, object_name, migration, present,
       to_jsonb(r) - array['object_type','object_name','migration','present'] as details
from (
-- 1) Expected tables.
with expected(schema_name, table_name, migration) as (values
 ('public','puente_sessions','20261211030000'),('puente_private','rate_limits','20261211030000'),
 ('public','puente_rooms','20261211040000'),('public','puente_room_members','20261211040000'),
 ('public','puente_room_messages','20261211040000'),('public','puente_room_tasks','20261211040000'),
 ('public','puente_segments','20261211050000'),('puente_private','ai_user_bursts','20261211080000'),
 ('puente_private','ai_guest_burst','20261211080000'),('public','connection_profiles','20261211100000'),
 ('puente_private','connection_invites','20261211100000'),('public','puente_shared_memories','20261211120000'),
 ('public','puente_preferences','20261211130000'),('public','puente_connection_receipts','20261211140000'),
 ('puente_private','connection_budget','20261211150000')
)
select 'table' as object_type, schema_name||'.'||table_name as object_name, migration,
       to_regclass(format('%I.%I',schema_name,table_name)) is not null as present
from expected
) r
union all
select object_type, object_name, migration, present,
       to_jsonb(r) - array['object_type','object_name','migration','present'] as details
from (
-- 2) Expected columns. This catches the reported room.kind and room_tasks.kind drift.
with expected(schema_name, table_name, column_name, migration) as (values
 ('public','puente_sessions','id','20261211030000'),('public','puente_sessions','owner_id','20261211030000'),
 ('public','puente_sessions','created_at','20261211030000'),('public','puente_sessions','language','20261211030000'),
 ('public','puente_sessions','source','20261211030000'),('public','puente_sessions','translation','20261211030000'),
 ('public','puente_sessions','notes','20261211030000'),('public','puente_sessions','kind','20261211090000'),
 ('public','puente_sessions','room_context','20261211090000'),('public','puente_sessions','moments','20261211110000'),
 ('public','puente_sessions','conversation_meta','20261211180000'),('public','puente_sessions','checkpoint_size','20261211180000'),
 ('public','puente_rooms','id','20261211040000'),('public','puente_rooms','owner_id','20261211040000'),
 ('public','puente_rooms','name','20261211040000'),('public','puente_rooms','created_at','20261211040000'),
 ('public','puente_rooms','kind','20261211060000'),('public','puente_rooms','expires_at','20261211150000'),
 ('public','puente_room_members','room_id','20261211040000'),('public','puente_room_members','user_id','20261211040000'),
 ('public','puente_room_messages','id','20261211040000'),('public','puente_room_messages','room_id','20261211040000'),
 ('public','puente_room_messages','sender_id','20261211040000'),('public','puente_room_messages','body','20261211040000'),
 ('public','puente_room_messages','created_at','20261211040000'),('public','puente_room_messages','channel','20261211090000'),
 ('public','puente_room_messages','speaker_name','20261211090000'),('public','puente_room_messages','allow_memory','20261211140000'),
 ('public','puente_room_tasks','id','20261211040000'),('public','puente_room_tasks','room_id','20261211040000'),
 ('public','puente_room_tasks','body','20261211040000'),('public','puente_room_tasks','done','20261211040000'),
 ('public','puente_room_tasks','created_at','20261211040000'),('public','puente_room_tasks','kind','20261211070000'),
 ('public','puente_room_tasks','is_decision','20261211110000'),
 ('public','puente_segments','session_id','20261211050000'),('public','puente_segments','position','20261211050000'),
 ('public','puente_segments','start_ms','20261211050000'),('public','puente_segments','source','20261211050000'),
 ('public','puente_segments','translation','20261211050000'),
 ('puente_private','rate_limits','user_id','20261211030000'),('puente_private','rate_limits','operation','20261211030000'),
 ('puente_private','rate_limits','day','20261211030000'),('puente_private','rate_limits','hits','20261211030000'),
 ('puente_private','ai_user_bursts','user_id','20261211080000'),('puente_private','ai_user_bursts','window_started','20261211080000'),
 ('puente_private','ai_user_bursts','hits','20261211080000'),('puente_private','ai_guest_burst','id','20261211080000'),
 ('puente_private','ai_guest_burst','window_started','20261211080000'),('puente_private','ai_guest_burst','hits','20261211080000'),
 ('public','connection_profiles','user_id','20261211100000'),('public','connection_profiles','display_name','20261211100000'),
 ('public','connection_profiles','bio','20261211100000'),('public','connection_profiles','interests','20261211100000'),
 ('public','connection_profiles','language','20261211100000'),('public','connection_profiles','voice','20261211100000'),
 ('public','connection_profiles','discoverable','20261211100000'),
 ('puente_private','connection_invites','code','20261211100000'),('puente_private','connection_invites','room_id','20261211100000'),
 ('puente_private','connection_invites','expires_at','20261211100000'),('puente_private','connection_invites','revoked_at','20261211100000'),
 ('public','puente_shared_memories','id','20261211120000'),('public','puente_shared_memories','room_id','20261211120000'),
 ('public','puente_shared_memories','author_id','20261211120000'),('public','puente_shared_memories','title','20261211120000'),
 ('public','puente_shared_memories','summary','20261211120000'),('public','puente_shared_memories','created_at','20261211120000'),
 ('public','puente_preferences','user_id','20261211130000'),('public','puente_preferences','preferences','20261211130000'),
 ('public','puente_connection_receipts','message_id','20261211140000'),('public','puente_connection_receipts','received_at','20261211140000'),
 ('puente_private','connection_budget','actor','20261211150000'),('puente_private','connection_budget','action','20261211150000'),
 ('puente_private','connection_budget','window_start','20261211150000'),('puente_private','connection_budget','hits','20261211150000')
)
select 'column' as object_type, schema_name||'.'||table_name||'.'||column_name as object_name, migration,
       (c.column_name is not null) as present, c.data_type, c.udt_name,
       c.is_nullable, c.column_default,
       has_column_privilege('authenticated', c.relid, c.attnum, 'INSERT') as authenticated_insert,
       has_column_privilege('authenticated', c.relid, c.attnum, 'UPDATE') as authenticated_update,
       has_column_privilege('anon', c.relid, c.attnum, 'SELECT, INSERT, UPDATE') as anon_access
from expected
left join (
    select table_schema as schema_name,
           table_name, column_name,
           data_type, udt_name,
           is_nullable, column_default, a.attrelid as relid, a.attnum
    from information_schema.columns cols
    join pg_attribute a on a.attrelid = to_regclass(format('%I.%I', cols.table_schema, cols.table_name))
      and a.attname = cols.column_name and not a.attisdropped
) c using (schema_name, table_name, column_name)
) r
union all
select object_type, object_name, migration, present,
       to_jsonb(r) - array['object_type','object_name','migration','present'] as details
from (
-- 3) RPCs that the app/migrations call, including the reported missing identity helper.
with expected(signature, migration) as (values
 ('puente_private.connection_create_room(text,text)','20261211100000'),
 ('puente_private.connection_allow(uuid,text,timestamptz,integer)','20261211150000'),
 ('puente_private.limit_temporary_messages()','20261211150000'),
 ('public.puente_consume_ai(text)','20261211160000'),('public.puente_consume_voice()','20261211170000'),
 ('public.puente_save_session(uuid,text,text,text,jsonb)','20261211050000'),
 ('public.puente_save_room_memory(uuid,uuid,text,text,text,jsonb)','20261211110000'),
 ('public.puente_room_member(uuid)','20261211150000'),('public.puente_create_room(text)','20261211100000'),
 ('public.puente_create_connection(text)','20261211100000'),('public.puente_join_room(uuid)','20261211150000'),
 ('public.connection_permanent_user()','20261211100000'),('public.connection_issue_invite(uuid)','20261211100000'),
 ('public.connection_revoke_invites(uuid)','20261211100000'),('public.connection_join_room(uuid,text)','20261211100000'),
 ('public.connection_leave_room(uuid)','20261211100000'),
 ('public.connection_save_event(uuid,text,text,text,jsonb,integer[])','20261211110000'),
 ('public.puente_list_room_members(uuid)','20261211120000'),('public.puente_remove_room_member(uuid,uuid)','20261211120000'),
 ('public.puente_acknowledge_connection(uuid,uuid[])','20261211140000'),
 ('public.puente_save_private_conversation(uuid,uuid,text,jsonb)','20261211140000'),
 ('public.puente_create_temporary_connection(text)','20261211150000'),
 ('public.puente_join_temporary_connection(uuid)','20261211150000'),
 ('public.puente_manage_temporary_invite(uuid,boolean)','20261211150000'),
 ('public.puente_checkpoint_conversation(uuid,text,integer,jsonb)','20261211180000'),
 ('public.puente_checkpoint_private_conversation(uuid,uuid,text,jsonb)','20261211190000')
)
select 'function' as object_type, signature as object_name, migration,
       to_regprocedure(signature) is not null as present,
       p.prorettype::regtype::text as return_type, p.prosecdef as security_definer,
       case when to_regprocedure(signature) is null then null else has_function_privilege('anon',to_regprocedure(signature),'execute') end as anon_execute,
       case when to_regprocedure(signature) is null then null else has_function_privilege('authenticated',to_regprocedure(signature),'execute') end as authenticated_execute
from expected left join pg_proc p on p.oid=to_regprocedure(signature)
) r
union all
select object_type, object_name, migration, present,
       to_jsonb(r) - array['object_type','object_name','migration','present'] as details
from (
-- 4) Explicit secondary indexes and primary-key indexes.
with expected(index_name, migration) as (values
 ('public.puente_sessions_owner_history','20261211030000'),('public.puente_room_messages_history','20261211040000'),
 ('public.puente_room_tasks_history','20261211040000'),('public.puente_expiring_rooms','20261211150000'),
 ('public.puente_shared_memories_room_created','20261211120000'),('puente_private.connection_invite_room','20261211100000'),
 ('public.puente_sessions_pkey','20261211030000'),('public.puente_rooms_pkey','20261211040000'),
 ('public.puente_room_members_pkey','20261211040000'),('public.puente_room_messages_pkey','20261211040000'),
 ('public.puente_room_tasks_pkey','20261211040000'),('public.puente_segments_pkey','20261211050000'),
 ('public.connection_profiles_pkey','20261211100000'),('puente_private.connection_invites_pkey','20261211100000'),
 ('public.puente_shared_memories_pkey','20261211120000'),('public.puente_preferences_pkey','20261211130000'),
 ('public.puente_connection_receipts_pkey','20261211140000'),('puente_private.rate_limits_pkey','20261211030000'),
 ('puente_private.ai_user_bursts_pkey','20261211080000'),('puente_private.ai_guest_burst_pkey','20261211080000'),
 ('puente_private.connection_budget_pkey','20261211150000')
)
select 'index' as object_type, index_name as object_name, migration, i.indexrelid is not null as present,
       i.indisvalid as valid, i.indisunique as unique_index,
       case when i.indexrelid is null then null else pg_get_indexdef(i.indexrelid) end as definition
from expected left join pg_index i on i.indexrelid=to_regclass(index_name)
) r
union all
select 'permissions', schema_name||'.'||table_name, null, true,
       to_jsonb(r) - array['object_type','object_name','migration','present'] as details
from (
-- 5) RLS and table grants. For guest users, anon should have no table grants.
-- signInAnonymously() receives the authenticated role and remains subject to RLS.
select n.nspname as schema_name, c.relname as table_name,
       (select jsonb_object_agg(k.conname, pg_get_constraintdef(k.oid) order by k.conname)
        from pg_constraint k where k.conrelid = c.oid) as constraints,
       (select jsonb_agg(p.policyname order by p.policyname) from pg_policies p
        where p.schemaname=n.nspname and p.tablename=c.relname) as all_policies,
       c.relrowsecurity as rls_enabled, c.relforcerowsecurity as rls_forced,
       has_table_privilege('anon',c.oid,'select') as anon_select,
       has_table_privilege('anon',c.oid,'insert') as anon_insert,
       has_table_privilege('anon',c.oid,'update') as anon_update,
       has_table_privilege('anon',c.oid,'delete') as anon_delete,
       has_table_privilege('authenticated',c.oid,'select') as authenticated_select,
       has_table_privilege('authenticated',c.oid,'insert') as authenticated_insert,
       has_table_privilege('authenticated',c.oid,'update') as authenticated_update,
       has_table_privilege('authenticated',c.oid,'delete') as authenticated_delete,
       exists(select 1 from pg_publication_tables p where p.pubname='supabase_realtime'
         and p.schemaname=n.nspname and p.tablename=c.relname) as in_realtime_publication
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where (n.nspname='public' and c.relname in ('puente_sessions','puente_segments','puente_rooms',
 'puente_room_members','puente_room_messages','puente_room_tasks','puente_shared_memories',
 'puente_preferences','puente_connection_receipts','connection_profiles'))
 or (n.nspname='puente_private' and c.relkind='r')
) r
union all
select object_type, object_name, migration, present,
       to_jsonb(r) - array['object_type','object_name','migration','present'] as details
from (
-- 6) Named RLS policies and Realtime publication tables.
with expected(schema_name, table_name, object_name, migration) as (values
 ('public','puente_sessions','puente_session_owner','20261211030000'),
 ('public','puente_segments','puente_segments_owner','20261211050000'),
 ('public','puente_rooms','puente_room_read','20261211040000'),
 ('public','puente_room_members','puente_member_read','20261211040000'),
 ('public','puente_room_messages','puente_message_read','20261211040000'),
 ('public','puente_room_messages','puente_message_send','20261211040000'),
 ('public','puente_room_tasks','puente_task_read','20261211040000'),
 ('public','puente_room_tasks','puente_task_add','20261211040000'),
 ('public','puente_room_tasks','puente_task_toggle','20261211040000'),
 ('public','connection_profiles','connection_profile_owner','20261211100000'),
 ('public','puente_shared_memories','puente_shared_memory_read','20261211120000'),
 ('public','puente_shared_memories','puente_shared_memory_insert','20261211120000'),
 ('public','puente_shared_memories','puente_shared_memory_delete','20261211120000'),
 ('public','puente_preferences','puente_preferences_owner','20261211130000'),
 ('public','puente_connection_receipts','puente_receipts_sender','20261211140000'),
 ('public','puente_room_tasks','puente_permanent_task_writer','20261211150000'),
 ('public','puente_shared_memories','puente_permanent_shared_memory','20261211150000'),
 ('realtime','messages','puente_presence_read','20261211090000'),
 ('realtime','messages','puente_presence_write','20261211090000')
)
select 'policy' as object_type, schema_name||'.'||table_name||'.'||object_name as object_name, migration,
 (p.policyname is not null) as present, p.roles, p.cmd, p.qual, p.with_check
from expected
left join pg_policies p on p.schemaname=expected.schema_name
 and p.tablename=expected.table_name and p.policyname=expected.object_name
) r
union all
select object_type, object_name, migration, present,
       to_jsonb(r) - array['object_type','object_name','migration','present'] as details
from (
with expected(table_name, migration) as (values
 ('puente_room_messages','20261211040000'),('puente_room_tasks','20261211040000')
)
select 'publication table' as object_type, 'public.'||table_name as object_name, migration,
 exists(select 1 from pg_publication_tables p where p.pubname='supabase_realtime'
  and p.schemaname='public' and p.tablename=expected.table_name) as present
from expected
) r
union all
select 'optional', 'cleanup and migration history', null, null::boolean,
       to_jsonb(r) - array['object_type','object_name','migration','present'] as details
from (
-- Optional expiry cleanup. Expired access is denied by RPC checks even if cron is absent.
select exists(select 1 from pg_extension where extname='pg_cron') as pg_cron_installed,
       to_regclass('cron.job') is not null as cron_job_catalog_available,
       to_regclass('supabase_migrations.schema_migrations') is not null as migration_history_table_available
) r
union all
select object_type, object_name, migration, present,
       to_jsonb(r) - array['object_type','object_name','migration','present'] as details
from (
select 'trigger' as object_type, 'public.puente_room_messages.puente_limit_temporary_messages' as object_name,
       '20261211150000' as migration, t.oid is not null as present,
       t.tgenabled in ('O','A') as enabled, pg_get_triggerdef(t.oid) as definition
from (values ('puente_limit_temporary_messages')) expected(trigger_name)
left join pg_trigger t on t.tgname=expected.trigger_name
 and t.tgrelid=to_regclass('public.puente_room_messages')
) r
order by present asc nulls last, migration, object_type, object_name;
