begin;

alter table public.puente_rooms add column if not exists expires_at timestamptz;
create index if not exists puente_expiring_rooms on public.puente_rooms (expires_at) where expires_at is not null;

create table if not exists puente_private.connection_budget (
  actor uuid not null,
  action text not null,
  window_start timestamptz not null,
  hits integer not null,
  primary key (actor, action)
);
alter table puente_private.connection_budget enable row level security;

create or replace function puente_private.connection_allow(p_actor uuid, p_action text, p_window timestamptz, p_limit integer)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare used integer;
begin
  insert into puente_private.connection_budget as budget (actor, action, window_start, hits)
    values (p_actor, p_action, p_window, 1)
    on conflict (actor, action) do update set window_start = p_window,
      hits = case when budget.window_start = p_window then budget.hits + 1 else 1 end
    where budget.window_start <> p_window or budget.hits < p_limit
    returning hits into used;
  return used is not null;
end;
$$;
revoke all on function puente_private.connection_allow(uuid,text,timestamptz,integer) from public, anon, authenticated;

create or replace function public.puente_room_member(p_room uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.puente_room_members member
    join public.puente_rooms room on room.id = member.room_id
    where room.id = p_room and member.user_id = (select auth.uid())
    and (
      (room.kind = 'connection' and room.expires_at > now())
      or (room.expires_at is null and public.connection_permanent_user())
    )
  );
$$;

create or replace function public.puente_create_temporary_connection(p_name text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  created uuid;
  invitation uuid;
  deadline timestamptz := now() + interval '24 hours';
begin
  if caller is null or coalesce(char_length(btrim(p_name)),0) not between 1 and 80 then
    raise exception 'Invalid conversation';
  end if;
  if not puente_private.connection_allow(caller, 'create', date_trunc('day', now()), 5)
    or not puente_private.connection_allow('00000000-0000-0000-0000-000000000000', 'create', date_trunc('hour', now()), 240) then
    return jsonb_build_object('limited', true);
  end if;
  insert into public.puente_rooms (owner_id, name, kind, expires_at)
    values (caller, btrim(p_name), 'connection', deadline) returning id into created;
  insert into public.puente_room_members (room_id, user_id) values (created, caller);
  insert into puente_private.connection_invites (room_id, expires_at) values (created, deadline) returning code into invitation;
  return jsonb_build_object('room', created, 'code', invitation);
end;
$$;

create or replace function public.puente_join_temporary_connection(p_code uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  destination uuid;
begin
  if caller is null then raise exception 'Authentication required'; end if;
  if not puente_private.connection_allow(caller, 'join', date_trunc('minute', now()), 8) then return null; end if;
  select room.id into destination from public.puente_rooms room
    join puente_private.connection_invites invite on invite.room_id = room.id
    where invite.code = p_code and room.kind = 'connection' and room.expires_at > now()
    for update of room;
  if not found or not exists (
    select 1 from puente_private.connection_invites where code = p_code and revoked_at is null and expires_at > now()
  ) then return null; end if;
  if exists (select 1 from public.puente_room_members where room_id = destination and user_id = caller) then return destination; end if;
  if (select count(*) from public.puente_room_members where room_id = destination) >= 2 then return null; end if;
  insert into public.puente_room_members (room_id, user_id) values (destination, caller);
  return destination;
end;
$$;

create or replace function public.puente_join_room(p_room uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  destination uuid;
  room_kind text;
begin
  if not public.connection_permanent_user() then raise exception 'A permanent account is required'; end if;
  select room_id into destination from puente_private.connection_invites where code = p_room;
  if not found then raise exception 'Invitation expired or unavailable'; end if;
  select kind into room_kind from public.puente_rooms where id = destination and expires_at is null for update;
  if not found or not exists (
    select 1 from puente_private.connection_invites where code = p_room and expires_at > clock_timestamp() and revoked_at is null
  ) then raise exception 'Invitation expired or unavailable'; end if;
  if exists (select 1 from public.puente_room_members where room_id = destination and user_id = caller) then return destination; end if;
  if room_kind = 'connection' and
    (select count(*) from public.puente_room_members where room_id = destination) >= 2 then
    raise exception 'This private conversation already has two participants';
  end if;
  insert into public.puente_room_members (room_id, user_id) values (destination, caller);
  return destination;
end;
$$;

create or replace function public.puente_manage_temporary_invite(p_room uuid, p_issue boolean)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  deadline timestamptz;
  invitation uuid;
begin
  select expires_at into deadline from public.puente_rooms where id = p_room and owner_id = auth.uid()
    and kind = 'connection' and expires_at > now() for update;
  if not found then raise exception 'Conversation unavailable'; end if;
  if p_issue and not puente_private.connection_allow(auth.uid(), 'invite', date_trunc('minute', now()), 4) then return null; end if;
  update puente_private.connection_invites set revoked_at = now() where room_id = p_room and revoked_at is null;
  if p_issue then
    insert into puente_private.connection_invites (room_id, expires_at) values (p_room, deadline) returning code into invitation;
  end if;
  return invitation;
end;
$$;

revoke all on function public.puente_create_temporary_connection(text), public.puente_join_temporary_connection(uuid),
  public.puente_manage_temporary_invite(uuid,boolean) from public, anon;
grant execute on function public.puente_create_temporary_connection(text), public.puente_join_temporary_connection(uuid),
  public.puente_manage_temporary_invite(uuid,boolean) to authenticated;

create or replace function puente_private.limit_temporary_messages()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.puente_rooms where id = new.room_id and expires_at is not null)
    and not puente_private.connection_allow(new.sender_id, 'send', date_trunc('minute', now()), 20) then
    raise exception 'Message limit reached';
  end if;
  return new;
end;
$$;
revoke all on function puente_private.limit_temporary_messages() from public, anon, authenticated;
drop trigger if exists puente_limit_temporary_messages on public.puente_room_messages;
create trigger puente_limit_temporary_messages after insert on public.puente_room_messages
  for each row execute function puente_private.limit_temporary_messages();

-- Keep anonymous room membership scoped to messaging and presence.
drop policy if exists puente_permanent_task_writer on public.puente_room_tasks;
create policy puente_permanent_task_writer on public.puente_room_tasks as restrictive for all to authenticated
  using (public.connection_permanent_user()) with check (public.connection_permanent_user());

drop policy if exists puente_permanent_shared_memory on public.puente_shared_memories;
create policy puente_permanent_shared_memory on public.puente_shared_memories as restrictive for all to authenticated
  using (public.connection_permanent_user()) with check (public.connection_permanent_user());

create or replace function public.puente_acknowledge_connection(p_room uuid, p_ids uuid[])
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null
    or not public.puente_room_member(p_room) or not exists (
      select 1 from public.puente_rooms where id = p_room and kind = 'connection'
    ) then raise exception 'Conversation unavailable'; end if;
  if coalesce(cardinality(p_ids), 0) not between 1 and 50 then raise exception 'Invalid messages'; end if;
  insert into public.puente_connection_receipts(message_id)
  select id from public.puente_room_messages
  where room_id = p_room and sender_id <> auth.uid() and id = any(p_ids)
  on conflict (message_id) do nothing;
end;
$$;
revoke all on function public.puente_acknowledge_connection(uuid, uuid[]) from public, anon;
grant execute on function public.puente_acknowledge_connection(uuid, uuid[]) to authenticated;

create or replace function public.puente_save_private_conversation(
  p_room uuid, p_id uuid, p_language text, p_messages jsonb
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  item_count integer;
  sources text;
  translations text;
  segments jsonb;
begin
  if not public.puente_room_member(p_room) or not exists (
    select 1 from public.puente_rooms where id = p_room and kind = 'connection'
  ) then raise exception 'Conversation unavailable'; end if;
  if p_messages is null or jsonb_typeof(p_messages) <> 'array' then raise exception 'Invalid messages'; end if;
  if jsonb_array_length(p_messages) not between 1 and 50 then raise exception 'Invalid message count'; end if;

  with authorized as (
    select m.id, m.created_at, m.body, btrim(item.translation) as translation,
      min(m.created_at) over () as started
    from jsonb_to_recordset(p_messages) as item(id uuid, translation text)
    join public.puente_room_messages m on m.id = item.id and m.room_id = p_room and m.allow_memory
    where char_length(btrim(item.translation)) between 1 and 2400
  )
  select count(distinct id),
    string_agg(body, E'\n' order by created_at, id),
    string_agg(translation, E'\n' order by created_at, id),
    jsonb_agg(jsonb_build_object('source', body, 'translation', translation,
      'start_ms', least(7200000, floor(extract(epoch from (created_at - started)) * 1000))) order by created_at, id)
  into item_count, sources, translations, segments
  from authorized;
  if item_count <> jsonb_array_length(p_messages) then raise exception 'Messages unavailable or not authorized'; end if;

  perform public.puente_save_session(p_id, p_language, sources, translations, segments);
  update public.puente_sessions set kind = 'conversation' where id = p_id and owner_id = auth.uid();
  return p_id;
end;
$$;
revoke all on function public.puente_save_private_conversation(uuid, uuid, text, jsonb) from public, anon;
grant execute on function public.puente_save_private_conversation(uuid, uuid, text, jsonb) to authenticated;

create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;
select cron.schedule('puente-expired-conversations', '*/10 * * * *', $cron$
  delete from public.puente_rooms where expires_at <= now();
  delete from puente_private.connection_budget where window_start < now() - interval '2 days';
$cron$);

commit;
