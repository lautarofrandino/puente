-- Read-only catalog checks for confirmed development. Every row must be true.
with required_tables(name) as (
 values ('connection_profiles'), ('puente_preferences'), ('puente_sessions'),
 ('puente_segments'), ('puente_rooms'), ('puente_room_members'), ('puente_room_messages'),
 ('puente_room_tasks'), ('puente_shared_memories'), ('puente_connection_receipts')
), routines(signature) as (
 values ('puente_consume_ai(text)'), ('puente_consume_voice()'),
 ('puente_list_room_members(uuid)'), ('puente_room_member(uuid)'),
 ('puente_save_room_memory(uuid,uuid,text,text,text,jsonb)')
), checks(label, ok) as (
 select 'rls + policies / ' || name, exists (
   select from pg_class c where c.oid = to_regclass('public.' || name)
   and c.relrowsecurity and exists (select from pg_policy where polrelid = c.oid)
 ) from required_tables
 union all
 select 'rpc / ' || signature,
   has_function_privilege('authenticated', to_regprocedure('public.' || signature), 'execute')
   and not has_function_privilege('anon', to_regprocedure('public.' || signature), 'execute')
 from routines
 union all
 select 'realtime / ' || name, exists (
   select from pg_publication_tables where pubname='supabase_realtime'
   and schemaname='public' and tablename=name
 ) from required_tables where name in ('puente_room_tasks','puente_room_messages')
 union all
 select 'projects', exists (
   select from pg_class where oid=to_regclass('public.puente_projects')
   and relkind='v' and 'security_invoker=true'=any(reloptions)
   and has_table_privilege('authenticated',oid,'select')
   and not has_table_privilege('anon',oid,'select')
 )
 union all
 select 'board guard', exists (
   select from pg_trigger where tgrelid=to_regclass('public.puente_room_tasks')
   and tgname='puente_board_guard' and tgenabled in ('O','A')
 )
 union all
 select 'board columns', count(*)=6 from information_schema.columns
 where table_schema='public' and table_name='puente_room_tasks'
 and column_name in ('author_id','assigned_to','due_on','in_progress','message_id','updated_at')
 union all
 select 'team alias', exists (select from pg_policies
   where schemaname='public' and tablename='puente_room_members' and policyname='team_alias')
)
select label, coalesce(ok,false) as ready from checks order by label;
