-- Included before COMMIT by scripts/reconcile.mjs. Abort if the repair is incomplete.
do $verify$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'puente_room_tasks'
      and column_name = 'kind' and data_type = 'text' and is_nullable = 'NO'
      and column_default = '''task''::text'
  ) or not has_column_privilege('authenticated','public.puente_room_tasks','kind','INSERT')
    or has_column_privilege('anon','public.puente_room_tasks','kind','INSERT')
    or has_column_privilege('authenticated','public.puente_room_tasks','room_id','UPDATE')
  then raise exception 'Review task kind, defaults and column grants'; end if;

  if exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r' and (
      (n.nspname = 'public' and c.relname in ('puente_sessions','puente_segments','puente_rooms',
        'puente_room_members','puente_room_messages','puente_room_tasks','puente_shared_memories',
        'puente_preferences','puente_connection_receipts','connection_profiles'))
      or (n.nspname = 'puente_private' and c.relname in ('rate_limits','ai_user_bursts',
        'ai_guest_burst','connection_budget','connection_invites'))
    ) and (not c.relrowsecurity or has_any_column_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE')
      or has_table_privilege('anon', c.oid, 'DELETE, TRUNCATE')
      or has_table_privilege('authenticated', c.oid, 'TRUNCATE'))
  ) then raise exception 'Review RLS and unexpected table grants'; end if;
end;
$verify$;
