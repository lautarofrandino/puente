-- PUENTE schema reconciliation, generated from the 17 ordered migrations in this repository.
-- Intended for staging SQL Editor only. Idempotent DDL; no table drops, data rewrites,
-- RLS disablement, service-role grants, scheduled row deletion, or production connection.
-- Review the read-only inventory first: supabase/tests/puente_remote_schema_diagnostic.sql
-- Base-table contents are preserved. Existing incompatible column types/constraints should
-- be corrected only after reviewing the diagnostic; this script intentionally does not cast data.
begin;


-- ===== 20261211030000_puente.sql =====
-- Use dedicated tables until the remote project's existing schema can be reviewed.
create table if not exists public.puente_sessions (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  language text not null check (language in ('en','es','pt','fr','de','it','ja','ko','zh')),
  source text not null check (char_length(source) <= 90000),
  translation text not null check (char_length(translation) <= 90000),
  notes jsonb check (notes is null or jsonb_typeof(notes) = 'object'),
  check (length(btrim(source)) + length(btrim(translation)) > 0)
);
create index if not exists puente_sessions_owner_history on public.puente_sessions (owner_id, created_at desc);
alter table public.puente_sessions enable row level security;
revoke all on public.puente_sessions from anon, authenticated;
grant select, insert, update, delete on public.puente_sessions to authenticated;
drop policy if exists puente_session_owner on public.puente_sessions;
create policy puente_session_owner on public.puente_sessions
  for all to authenticated using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create schema if not exists puente_private;
create table if not exists puente_private.rate_limits (
  user_id uuid not null references auth.users(id) on delete cascade,
  operation text not null,
  day date not null,
  hits integer not null,
  primary key (user_id, operation)
);
alter table puente_private.rate_limits enable row level security;

create or replace function public.puente_consume_ai(p_operation text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  today date := (now() at time zone 'utc')::date;
  quota integer;
  used integer;
begin
  quota := case p_operation when 'live' then 5 when 'translate' then 15
    when 'summarize' then 10 when 'ask' then 20 else 0 end;
  if caller is null or quota = 0 then return false; end if;

  insert into puente_private.rate_limits as limits (user_id, operation, day, hits)
    values (caller, p_operation, today, 1)
    on conflict (user_id, operation) do update set day = today,
      hits = case when limits.day = today then limits.hits + 1 else 1 end
    where limits.day <> today or limits.hits < quota
    returning hits into used;
  return used is not null;
end;
$$;
revoke all on function public.puente_consume_ai(text) from public, anon;
grant execute on function public.puente_consume_ai(text) to authenticated;


-- ===== 20261211040000_build.sql =====
create table if not exists public.puente_rooms (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now()
);
create table if not exists public.puente_room_members (
  room_id uuid not null references public.puente_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (room_id, user_id)
);
create table if not exists public.puente_room_messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.puente_rooms(id) on delete cascade,
  sender_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 1200),
  created_at timestamptz not null default now()
);
create index if not exists puente_room_messages_history on public.puente_room_messages (room_id, created_at desc);
create table if not exists public.puente_room_tasks (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.puente_rooms(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 240),
  done boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists puente_room_tasks_history on public.puente_room_tasks (room_id, created_at);

alter table public.puente_rooms enable row level security;
alter table public.puente_room_members enable row level security;
alter table public.puente_room_messages enable row level security;
alter table public.puente_room_tasks enable row level security;
revoke all on public.puente_rooms, public.puente_room_members,
  public.puente_room_messages, public.puente_room_tasks from anon, authenticated;
grant select on public.puente_rooms, public.puente_room_members,
  public.puente_room_messages, public.puente_room_tasks to authenticated;
grant insert (room_id, body) on public.puente_room_messages, public.puente_room_tasks to authenticated;
grant update (done) on public.puente_room_tasks to authenticated;

create or replace function public.puente_room_member(p_room uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.puente_room_members
    where room_id = p_room and user_id = (select auth.uid())
  );
$$;

create or replace function public.puente_create_room(p_name text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  room uuid;
begin
  if caller is null then raise exception 'Authentication required'; end if;
  insert into public.puente_rooms (owner_id, name) values (caller, btrim(p_name)) returning id into room;
  insert into public.puente_room_members (room_id, user_id) values (room, caller);
  return room;
end;
$$;

create or replace function public.puente_join_room(p_room uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
begin
  if caller is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.puente_rooms where id = p_room) then
    raise exception 'Room unavailable';
  end if;
  insert into public.puente_room_members (room_id, user_id) values (p_room, caller) on conflict do nothing;
  return p_room;
end;
$$;

revoke all on function public.puente_room_member(uuid), public.puente_create_room(text),
  public.puente_join_room(uuid) from public, anon;
grant execute on function public.puente_room_member(uuid), public.puente_create_room(text),
  public.puente_join_room(uuid) to authenticated;

drop policy if exists puente_room_read on public.puente_rooms;
create policy puente_room_read on public.puente_rooms for select to authenticated
  using (public.puente_room_member(id));
drop policy if exists puente_member_read on public.puente_room_members;
create policy puente_member_read on public.puente_room_members for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists puente_message_read on public.puente_room_messages;
create policy puente_message_read on public.puente_room_messages for select to authenticated
  using (public.puente_room_member(room_id));
drop policy if exists puente_message_send on public.puente_room_messages;
create policy puente_message_send on public.puente_room_messages for insert to authenticated
  with check (sender_id = (select auth.uid()) and public.puente_room_member(room_id));
drop policy if exists puente_task_read on public.puente_room_tasks;
create policy puente_task_read on public.puente_room_tasks for select to authenticated
  using (public.puente_room_member(room_id));
drop policy if exists puente_task_add on public.puente_room_tasks;
create policy puente_task_add on public.puente_room_tasks for insert to authenticated
  with check (public.puente_room_member(room_id));
drop policy if exists puente_task_toggle on public.puente_room_tasks;
create policy puente_task_toggle on public.puente_room_tasks for update to authenticated
  using (public.puente_room_member(room_id)) with check (public.puente_room_member(room_id));

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'puente_room_messages'
    ) then
      alter publication supabase_realtime add table public.puente_room_messages;
    end if;
    if not exists (
      select 1 from pg_publication_tables where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'puente_room_tasks'
    ) then
      alter publication supabase_realtime add table public.puente_room_tasks;
    end if;
  end if;
end;
$$;

create or replace function public.puente_consume_ai(p_operation text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  today date := (now() at time zone 'utc')::date;
  quota integer;
  used integer;
begin
  quota := case p_operation when 'live' then 5 when 'translate' then 15
    when 'summarize' then 10 when 'ask' then 20 when 'room_translate' then 100
    when 'room_summary' then 10 else 0 end;
  if caller is null or quota = 0 then return false; end if;
  insert into puente_private.rate_limits as limits (user_id, operation, day, hits)
    values (caller, p_operation, today, 1)
    on conflict (user_id, operation) do update set day = today,
      hits = case when limits.day = today then limits.hits + 1 else 1 end
    where limits.day <> today or limits.hits < quota
    returning hits into used;
  return used is not null;
end;
$$;


-- ===== 20261211050000_segments.sql =====
create table if not exists public.puente_segments (
  session_id uuid not null references public.puente_sessions(id) on delete cascade,
  position integer not null check (position >= 0),
  start_ms integer not null check (start_ms between 0 and 7200000),
  source text not null check (char_length(source) <= 90000),
  translation text not null check (char_length(translation) <= 90000),
  primary key (session_id, position)
);

alter table public.puente_segments enable row level security;
revoke all on public.puente_segments from anon, authenticated;
grant select, insert on public.puente_segments to authenticated;
drop policy if exists puente_segments_owner on public.puente_segments;
create policy puente_segments_owner on public.puente_segments for all to authenticated
  using (exists (
    select 1 from public.puente_sessions as session
    where session.id = session_id and session.owner_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.puente_sessions as session
    where session.id = session_id and session.owner_id = (select auth.uid())
  ));

create or replace function public.puente_save_session(
  p_id uuid, p_language text, p_source text, p_translation text, p_segments jsonb
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  created uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_segments is null or jsonb_typeof(p_segments) <> 'array' then raise exception 'Invalid segments'; end if;
  if jsonb_array_length(p_segments) not between 1 and 500 then raise exception 'Invalid segment count'; end if;

  insert into public.puente_sessions (id, language, source, translation)
    values (p_id, p_language, p_source, p_translation)
    on conflict (id) do nothing returning id into created;

  if created is not null then
    insert into public.puente_segments (session_id, position, start_ms, source, translation)
    select created, (segment.ordinality - 1)::integer, (segment.value ->> 'start_ms')::integer,
      segment.value ->> 'source', segment.value ->> 'translation'
    from jsonb_array_elements(p_segments) with ordinality as segment(value, ordinality);
  elsif not exists (
    select 1 from public.puente_sessions where id = p_id and owner_id = auth.uid()
  ) then
    raise exception 'Session unavailable';
  end if;
  return p_id;
end;
$$;
revoke all on function public.puente_save_session(uuid, text, text, text, jsonb) from public, anon;
grant execute on function public.puente_save_session(uuid, text, text, text, jsonb) to authenticated;


-- ===== 20261211060000_connect.sql =====
alter table public.puente_rooms add column if not exists kind text not null default 'team'
  check (kind in ('team', 'connection'));

create or replace function public.puente_create_connection(p_name text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  room uuid;
begin
  if caller is null then raise exception 'Authentication required'; end if;
  insert into public.puente_rooms (owner_id, name, kind)
    values (caller, btrim(p_name), 'connection') returning id into room;
  insert into public.puente_room_members (room_id, user_id) values (room, caller);
  return room;
end;
$$;

revoke all on function public.puente_create_connection(text) from public, anon;
grant execute on function public.puente_create_connection(text) to authenticated;

create or replace function public.puente_join_room(p_room uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  room_kind text;
begin
  if caller is null then raise exception 'Authentication required'; end if;
  select kind into room_kind from public.puente_rooms where id = p_room for update;
  if not found then raise exception 'Room unavailable'; end if;
  if exists (select 1 from public.puente_room_members where room_id = p_room and user_id = caller) then
    return p_room;
  end if;
  if room_kind = 'connection' and
    (select count(*) from public.puente_room_members where room_id = p_room) >= 2 then
    raise exception 'This private conversation already has two participants';
  end if;
  insert into public.puente_room_members (room_id, user_id) values (p_room, caller) on conflict do nothing;
  return p_room;
end;
$$;


-- ===== 20261211070000_room_ideas.sql =====
alter table public.puente_room_tasks add column if not exists kind text not null default 'task'
  check (kind in ('task', 'idea'));
grant insert (kind) on public.puente_room_tasks to authenticated;


-- ===== 20261211080000_ai_burst_limits.sql =====
create table if not exists puente_private.ai_user_bursts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_started timestamptz not null,
  hits integer not null
);
create table if not exists puente_private.ai_guest_burst (
  id boolean primary key check (id),
  window_started timestamptz not null,
  hits integer not null
);
alter table puente_private.ai_user_bursts enable row level security;
alter table puente_private.ai_guest_burst enable row level security;

create or replace function public.puente_consume_ai(p_operation text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  guest boolean := coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'true';
  today date := (now() at time zone 'utc')::date;
  minute_start timestamptz := date_trunc('minute', now());
  quota integer;
  used integer;
begin
  quota := case p_operation when 'live' then 5 when 'translate' then 15
    when 'summarize' then 10 when 'ask' then 20 when 'room_translate' then 100
    when 'room_summary' then 10 else 0 end;
  if caller is null or quota = 0 then return false; end if;

  insert into puente_private.ai_user_bursts as limits (user_id, window_started, hits)
    values (caller, minute_start, 1)
    on conflict (user_id) do update set window_started = minute_start,
      hits = case when limits.window_started = minute_start then limits.hits + 1 else 1 end
    where limits.window_started <> minute_start or limits.hits < 20
    returning hits into used;
  if used is null then return false; end if;

  if guest then
    insert into puente_private.ai_guest_burst as limits (id, window_started, hits)
      values (true, minute_start, 1)
      on conflict (id) do update set window_started = minute_start,
        hits = case when limits.window_started = minute_start then limits.hits + 1 else 1 end
      where limits.window_started <> minute_start or limits.hits < 120
      returning hits into used;
    if used is null then return false; end if;
  end if;

  insert into puente_private.rate_limits as limits (user_id, operation, day, hits)
    values (caller, p_operation, today, 1)
    on conflict (user_id, operation) do update set day = today,
      hits = case when limits.day = today then limits.hits + 1 else 1 end
    where limits.day <> today or limits.hits < quota
    returning hits into used;
  return used is not null;
end;
$$;
revoke all on function public.puente_consume_ai(text) from public, anon;
grant execute on function public.puente_consume_ai(text) to authenticated;


-- ===== 20261211090000_voice_channels.sql =====
alter table public.puente_room_messages add column if not exists channel text not null default 'general'
  check (channel in ('general', 'voice'));
alter table public.puente_room_messages add column if not exists speaker_name text
  check (speaker_name is null or char_length(btrim(speaker_name)) between 1 and 40);
grant insert (channel, speaker_name) on public.puente_room_messages to authenticated;

alter table public.puente_sessions add column if not exists kind text not null default 'event'
  check (kind in ('event', 'conversation', 'team'));

alter table public.puente_sessions add column if not exists room_context jsonb
  check (room_context is null or jsonb_typeof(room_context) = 'array');

create or replace function public.puente_save_room_memory(
  p_room uuid, p_id uuid, p_language text, p_source text, p_translation text, p_segments jsonb
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  room_kind text;
begin
  select kind into room_kind from public.puente_rooms where id = p_room;
  if not found then raise exception 'Room unavailable'; end if;
  perform public.puente_save_session(p_id, p_language, p_source, p_translation, p_segments);
  update public.puente_sessions
    set kind = case when room_kind = 'connection' then 'conversation' else 'team' end,
      room_context = (
        select coalesce(jsonb_agg(item), '[]'::jsonb)
        from (
          select kind, body, done from public.puente_room_tasks
          where room_id = p_room order by created_at desc limit 50
        ) as item
      )
    where id = p_id and owner_id = auth.uid();
  return p_id;
end;
$$;
revoke all on function public.puente_save_room_memory(uuid, uuid, text, text, text, jsonb) from public, anon;
grant execute on function public.puente_save_room_memory(uuid, uuid, text, text, text, jsonb) to authenticated;

do $$
begin
  if to_regclass('realtime.messages') is not null and to_regprocedure('realtime.topic()') is not null then
    execute 'drop policy if exists puente_presence_read on realtime.messages';
    execute 'drop policy if exists puente_presence_write on realtime.messages';
    execute $policy$
      create policy puente_presence_read on realtime.messages for select to authenticated
        using (extension = 'presence' and (
          case when (select realtime.topic()) ~ '^puente-presence:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
          then public.puente_room_member(substring((select realtime.topic()) from 17)::uuid)
          else false end
        ))
    $policy$;
    execute $policy$
      create policy puente_presence_write on realtime.messages for insert to authenticated
        with check (extension = 'presence' and (
          case when (select realtime.topic()) ~ '^puente-presence:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
          then public.puente_room_member(substring((select realtime.topic()) from 17)::uuid)
          else false end
        ))
    $policy$;
  end if;
end;
$$;


-- ===== 20261211100000_connection_identity_invites.sql =====
create table if not exists public.connection_profiles (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 40),
  bio text not null default '' check (char_length(bio) <= 280),
  interests text not null default '' check (char_length(interests) <= 240),
  language text not null check (language in ('en','es','pt','fr','de','it','ja','ko','zh')),
  voice text not null check (voice in ('openai:coral','openai:alloy','openai:marin','openai:cedar')),
  discoverable boolean not null default false
);
alter table public.connection_profiles enable row level security;
revoke all on public.connection_profiles from public, anon, authenticated;
grant select, insert, update on public.connection_profiles to authenticated;
drop policy if exists connection_profile_owner on public.connection_profiles;
create policy connection_profile_owner on public.connection_profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create or replace function public.connection_permanent_user()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from auth.users where id = (select auth.uid()) and not coalesce(is_anonymous, false));
$$;
revoke all on function public.connection_permanent_user() from public, anon;
grant execute on function public.connection_permanent_user() to authenticated;

create table if not exists puente_private.connection_invites (
  code uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.puente_rooms(id) on delete cascade,
  expires_at timestamptz not null,
  revoked_at timestamptz
);
alter table puente_private.connection_invites enable row level security;
create index if not exists connection_invite_room on puente_private.connection_invites (room_id);

create or replace function public.puente_room_member(p_room uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select public.connection_permanent_user() and exists (
    select 1 from public.puente_room_members where room_id = p_room and user_id = (select auth.uid())
  );
$$;

create or replace function puente_private.connection_create_room(p_name text, p_kind text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  room uuid;
begin
  if not public.connection_permanent_user() then raise exception 'A permanent account is required'; end if;
  insert into public.puente_rooms (owner_id, name, kind) values (caller, btrim(p_name), p_kind) returning id into room;
  insert into public.puente_room_members (room_id, user_id) values (room, caller);
  return room;
end;
$$;
revoke all on function puente_private.connection_create_room(text,text) from public, anon, authenticated;
create or replace function public.puente_create_room(p_name text)
returns uuid language sql security definer set search_path = ''
as $$ select puente_private.connection_create_room(p_name, 'team'); $$;
create or replace function public.puente_create_connection(p_name text)
returns uuid language sql security definer set search_path = ''
as $$ select puente_private.connection_create_room(p_name, 'connection'); $$;

create or replace function public.connection_issue_invite(p_room uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  issued uuid;
begin
  if not public.connection_permanent_user() then raise exception 'A permanent account is required'; end if;
  perform 1 from public.puente_rooms where id = p_room and owner_id = auth.uid() for update;
  if not found then raise exception 'Room owner required'; end if;
  update puente_private.connection_invites set revoked_at = now()
    where room_id = p_room and revoked_at is null and expires_at > now();
  insert into puente_private.connection_invites (room_id, expires_at) values (p_room, now() + interval '24 hours')
    returning code into issued;
  return issued;
end;
$$;

create or replace function public.connection_revoke_invites(p_room uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.puente_rooms where id = p_room and owner_id = auth.uid() for update;
  if not found or not public.connection_permanent_user() then raise exception 'Room owner required'; end if;
  update puente_private.connection_invites set revoked_at = now() where room_id = p_room and revoked_at is null;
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
  select kind into room_kind from public.puente_rooms where id = destination for update;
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

create or replace function public.connection_join_room(p_code uuid, p_kind text)
returns uuid language plpgsql security definer set search_path = ''
as $$
begin
  if not public.connection_permanent_user() then raise exception 'A permanent account is required'; end if;
  if not exists (
    select 1 from puente_private.connection_invites as invite
    join public.puente_rooms as room on room.id = invite.room_id
    where invite.code = p_code and room.kind = p_kind
  ) then raise exception 'Invitation expired or belongs to a different kind'; end if;
  return public.puente_join_room(p_code);
end;
$$;
revoke all on function public.connection_join_room(uuid,text) from public, anon;
grant execute on function public.connection_join_room(uuid,text) to authenticated;

create or replace function public.connection_leave_room(p_room uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.puente_room_member(p_room) then raise exception 'Room unavailable'; end if;
  if exists (select 1 from public.puente_rooms where id = p_room and owner_id = auth.uid()) then
    raise exception 'Room owner cannot leave';
  end if;
  delete from public.puente_room_members where room_id = p_room and user_id = auth.uid();
end;
$$;
revoke all on function public.connection_issue_invite(uuid), public.connection_revoke_invites(uuid),
  public.connection_leave_room(uuid) from public, anon;
grant execute on function public.connection_issue_invite(uuid), public.connection_revoke_invites(uuid),
  public.connection_leave_room(uuid) to authenticated;


-- ===== 20261211110000_connection_memory_moments.sql =====
alter table public.puente_sessions add column if not exists moments integer[] not null default '{}'
  check (cardinality(moments) <= 50 and (cardinality(moments) = 0 or
    (0 <= all(moments) and 7200000 >= all(moments) and array_position(moments, null) is null)));

alter table public.puente_room_tasks add column if not exists is_decision boolean not null default false
  check (not is_decision or kind = 'idea');
grant insert (is_decision) on public.puente_room_tasks to authenticated;

create or replace function public.puente_save_room_memory(
  p_room uuid, p_id uuid, p_language text, p_source text, p_translation text, p_segments jsonb
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare room_kind text;
begin
  select kind into room_kind from public.puente_rooms where id = p_room;
  if not found then raise exception 'Room unavailable'; end if;
  perform public.puente_save_session(p_id, p_language, p_source, p_translation, p_segments);
  update public.puente_sessions set
    kind = case when room_kind = 'connection' then 'conversation' else 'team' end,
    room_context = (
      select coalesce(jsonb_agg(item), '[]'::jsonb) from (
        select case when is_decision then 'decision' else kind end as kind, body, done
        from public.puente_room_tasks where room_id = p_room order by created_at desc limit 50
      ) as item
    )
    where id = p_id and owner_id = auth.uid();
  return p_id;
end;
$$;

create or replace function public.connection_save_event(
  p_id uuid, p_language text, p_source text, p_translation text, p_segments jsonb, p_moments integer[]
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
begin
  perform public.puente_save_session(p_id, p_language, p_source, p_translation, p_segments);
  update public.puente_sessions set moments = p_moments where id = p_id and owner_id = auth.uid();
  return p_id;
end;
$$;
revoke all on function public.connection_save_event(uuid, text, text, text, jsonb, integer[]) from public, anon;
grant execute on function public.connection_save_event(uuid, text, text, text, jsonb, integer[]) to authenticated;


-- ===== 20261211120000_puente_shared_memory.sql =====
create table if not exists public.puente_shared_memories (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.puente_rooms(id) on delete cascade,
  author_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  summary text not null check (char_length(btrim(summary)) between 1 and 6000),
  created_at timestamptz not null default now()
);
create index if not exists puente_shared_memories_room_created on public.puente_shared_memories(room_id, created_at desc);
alter table public.puente_shared_memories enable row level security;
revoke all on public.puente_shared_memories from public, anon, authenticated;
grant select, delete on public.puente_shared_memories to authenticated;
grant insert (room_id, title, summary) on public.puente_shared_memories to authenticated;

drop policy if exists puente_shared_memory_read on public.puente_shared_memories;
create policy puente_shared_memory_read on public.puente_shared_memories for select to authenticated
  using (public.puente_room_member(room_id));
drop policy if exists puente_shared_memory_insert on public.puente_shared_memories;
create policy puente_shared_memory_insert on public.puente_shared_memories for insert to authenticated
  with check (author_id = (select auth.uid()) and public.puente_room_member(room_id));
drop policy if exists puente_shared_memory_delete on public.puente_shared_memories;
create policy puente_shared_memory_delete on public.puente_shared_memories for delete to authenticated
  using (author_id = (select auth.uid()) and public.puente_room_member(room_id));

create or replace function public.puente_list_room_members(p_room uuid)
returns table(member_id uuid, room_role text, speaker_name text)
language sql stable security definer set search_path = ''
as $$
  select member.user_id, case when member.user_id = room.owner_id then 'owner' else 'member' end,
    (select message.speaker_name from public.puente_room_messages as message
      where message.room_id = room.id and message.sender_id = member.user_id and message.speaker_name is not null
      order by message.created_at desc limit 1)
  from public.puente_room_members as member
  join public.puente_rooms as room on room.id = member.room_id
  where room.id = p_room and public.puente_room_member(p_room);
$$;

create or replace function public.puente_remove_room_member(p_room uuid, p_member uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if p_member = auth.uid() or not public.puente_room_member(p_room) then raise exception 'Room owner required'; end if;
  perform 1 from public.puente_rooms where id = p_room and owner_id = auth.uid() for update;
  if not found then raise exception 'Room owner required'; end if;
  delete from public.puente_room_members where room_id = p_room and user_id = p_member;
end;
$$;
revoke all on function public.puente_list_room_members(uuid), public.puente_remove_room_member(uuid, uuid) from public, anon;
grant execute on function public.puente_list_room_members(uuid), public.puente_remove_room_member(uuid, uuid) to authenticated;


-- ===== 20261211130000_puente_preferences.sql =====
create table if not exists public.puente_preferences (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  preferences jsonb not null,
  check (jsonb_typeof(preferences) = 'object' and pg_column_size(preferences) <= 4096)
);
alter table public.puente_preferences enable row level security;
revoke all on public.puente_preferences from public, anon, authenticated;
grant select, insert, update on public.puente_preferences to authenticated;
drop policy if exists puente_preferences_owner on public.puente_preferences;
create policy puente_preferences_owner on public.puente_preferences for all to authenticated
  using (user_id = (select auth.uid()) and public.connection_permanent_user())
  with check (user_id = (select auth.uid()) and public.connection_permanent_user());


-- ===== 20261211140000_puente_connection_consent.sql =====
alter table public.puente_room_messages add column if not exists allow_memory boolean not null default false;
grant insert (allow_memory) on public.puente_room_messages to authenticated;

create table if not exists public.puente_connection_receipts (
  message_id uuid primary key references public.puente_room_messages(id) on delete cascade,
  received_at timestamptz not null default now()
);
alter table public.puente_connection_receipts enable row level security;
revoke all on public.puente_connection_receipts from public, anon, authenticated;
grant select on public.puente_connection_receipts to authenticated;

drop policy if exists puente_receipts_sender on public.puente_connection_receipts;
create policy puente_receipts_sender on public.puente_connection_receipts for select to authenticated
using (exists (
  select 1 from public.puente_room_messages m
  where m.id = message_id and m.sender_id = (select auth.uid())
));

create or replace function public.puente_acknowledge_connection(p_room uuid, p_ids uuid[])
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not public.connection_permanent_user()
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
  if not public.connection_permanent_user() or not exists (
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

-- Keep the existing team memory path. Private snapshots must go through the consent check.
create or replace function public.puente_save_room_memory(
  p_room uuid, p_id uuid, p_language text, p_source text, p_translation text, p_segments jsonb
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
begin
  if not exists (select 1 from public.puente_rooms where id = p_room and kind = 'team') then
    raise exception 'Team unavailable';
  end if;
  perform public.puente_save_session(p_id, p_language, p_source, p_translation, p_segments);
  update public.puente_sessions set
    kind = 'team',
    room_context = (
      select coalesce(jsonb_agg(item), '[]'::jsonb) from (
        select case when is_decision then 'decision' else kind end as kind, body, done
        from public.puente_room_tasks where room_id = p_room order by created_at desc limit 50
      ) as item
    )
    where id = p_id and owner_id = auth.uid();
  return p_id;
end;
$$;


-- ===== 20261211150000_puente_guest_connections.sql =====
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

-- Intentionally do not install/schedule pg_cron here. Existing data is preserved;
-- expired-room access is still denied by puente_room_member and invite RPC checks.


-- ===== 20261211160000_puente_conversation_audio_quota.sql =====
create or replace function public.puente_consume_ai(p_operation text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  guest boolean := coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'true';
  today date := (now() at time zone 'utc')::date;
  minute_start timestamptz := date_trunc('minute', now());
  quota integer;
  used integer;
begin
  quota := case p_operation when 'live' then 5 when 'translate' then 15
    when 'summarize' then 10 when 'ask' then 20 when 'room_translate' then 100
    when 'room_summary' then 10 when 'speech' then 100 when 'conversation_audio' then 100 else 0 end;
  if caller is null or quota = 0 then return false; end if;

  insert into puente_private.ai_user_bursts as limits (user_id, window_started, hits)
    values (caller, minute_start, 1)
    on conflict (user_id) do update set window_started = minute_start,
      hits = case when limits.window_started = minute_start then limits.hits + 1 else 1 end
    where limits.window_started <> minute_start or limits.hits < 20
    returning hits into used;
  if used is null then return false; end if;

  if guest then
    insert into puente_private.ai_guest_burst as limits (id, window_started, hits)
      values (true, minute_start, 1)
      on conflict (id) do update set window_started = minute_start,
        hits = case when limits.window_started = minute_start then limits.hits + 1 else 1 end
      where limits.window_started <> minute_start or limits.hits < 120
      returning hits into used;
    if used is null then return false; end if;
  end if;

  insert into puente_private.rate_limits as limits (user_id, operation, day, hits)
    values (caller, p_operation, today, 1)
    on conflict (user_id, operation) do update set day = today,
      hits = case when limits.day = today then limits.hits + 1 else 1 end
    where limits.day <> today or limits.hits < quota
    returning hits into used;
  return used is not null;
end;
$$;
revoke all on function public.puente_consume_ai(text) from public, anon;
grant execute on function public.puente_consume_ai(text) to authenticated;


-- ===== 20261211170000_puente_voice_diagnostics.sql =====
-- The separate RPC makes a missing deployment distinguishable from an exhausted budget.
create or replace function public.puente_consume_voice()
returns boolean language sql security invoker set search_path = ''
as $$ select public.puente_consume_ai('speech'); $$;

revoke all on function public.puente_consume_voice() from public, anon;
grant execute on function public.puente_consume_voice() to authenticated;


-- ===== 20261211180000_puente_conversation_checkpoints.sql =====
alter table public.puente_sessions add column if not exists conversation_meta jsonb;
alter table public.puente_sessions add column if not exists checkpoint_size integer not null default 0;

create or replace function public.puente_checkpoint_conversation(
  p_id uuid, p_language text, p_duration_ms integer, p_segments jsonb
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  saved uuid;
  total integer;
  original text;
  translated text;
  participant_sides jsonb;
  receivers jsonb;
  origins jsonb;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_segments is null or jsonb_typeof(p_segments) <> 'array' then raise exception 'Invalid segments'; end if;
  total := jsonb_array_length(p_segments);
  if total not between 1 and 500 or pg_column_size(p_segments) > 500000
    or p_duration_ms is null or p_duration_ms not between 0 and 7200000 then
    raise exception 'Invalid conversation checkpoint';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_segments) entry
    where coalesce(entry->>'side', '') not in ('0', '1')
       or coalesce(entry->>'target', '') not in ('en','es','pt','fr','de','it','ja','ko','zh')
       or coalesce(entry->>'originalLanguage', 'en') not in ('en','es','pt','fr','de','it','ja','ko','zh')
       or coalesce(length(btrim(entry->>'source')), 0) < 1
       or coalesce(length(btrim(entry->>'translation')), 0) < 1
  ) then raise exception 'Invalid segment'; end if;

  select string_agg(value->>'source', E'\n' order by ordinality),
         string_agg(value->>'translation', E'\n' order by ordinality),
         jsonb_agg(distinct value->'side'),
         jsonb_agg(distinct value->'target'),
         coalesce(jsonb_agg(distinct value->'originalLanguage') filter (where value->>'originalLanguage' is not null), '[]'::jsonb)
    into original, translated, participant_sides, receivers, origins
    from jsonb_array_elements(p_segments) with ordinality;

  insert into public.puente_sessions as existing
    (id, owner_id, language, source, translation, kind, checkpoint_size, conversation_meta)
  values (p_id, auth.uid(), p_language, original, translated, 'conversation', total,
    jsonb_build_object('durationMs', p_duration_ms, 'participants', participant_sides, 'sourceLanguages', origins, 'targetLanguages', receivers))
  on conflict (id) do update set
    source = excluded.source, translation = excluded.translation, checkpoint_size = excluded.checkpoint_size,
    conversation_meta = excluded.conversation_meta
  where existing.owner_id = auth.uid() and existing.kind = 'conversation'
    and existing.checkpoint_size <= excluded.checkpoint_size
    and coalesce((existing.conversation_meta->>'durationMs')::integer, 0) <= p_duration_ms
  returning id into saved;

  if saved is null then
    if exists (select 1 from public.puente_sessions where id = p_id and owner_id = auth.uid() and kind = 'conversation') then
      return p_id;
    end if;
    raise exception 'Conversation unavailable';
  end if;

  insert into public.puente_segments (session_id, position, start_ms, source, translation)
  select saved, (ordinality - 1)::integer, (value->>'start_ms')::integer, value->>'source', value->>'translation'
    from jsonb_array_elements(p_segments) with ordinality
  on conflict (session_id, position) do nothing;
  return saved;
end;
$$;

revoke all on function public.puente_checkpoint_conversation(uuid,text,integer,jsonb) from public, anon;
grant execute on function public.puente_checkpoint_conversation(uuid,text,integer,jsonb) to authenticated;


-- ===== 20261211190000_puente_remote_checkpoints.sql =====
create or replace function public.puente_checkpoint_private_conversation(
  p_room uuid, p_id uuid, p_language text, p_messages jsonb
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  authorized_count integer;
  elapsed integer;
  normalized jsonb;
begin
  if not public.puente_room_member(p_room) or not exists (
    select 1 from public.puente_rooms where id = p_room and kind = 'connection'
  ) then raise exception 'Conversation unavailable'; end if;
  if p_messages is null or jsonb_typeof(p_messages) <> 'array' then raise exception 'Invalid messages'; end if;
  if jsonb_array_length(p_messages) not between 1 and 500 or pg_column_size(p_messages) > 500000 then
    raise exception 'Invalid message count';
  end if;

  with authorized as (
    select message.id, message.created_at, message.sender_id, message.body,
      btrim(entry.value->>'translation') as translated, entry.ordinality,
      min(message.created_at) over () as started
    from jsonb_array_elements(p_messages) with ordinality as entry(value, ordinality)
    join public.puente_room_messages message on message.id = (entry.value->>'id')::uuid
      and message.room_id = p_room and message.allow_memory
    where char_length(btrim(entry.value->>'translation')) between 1 and 2400
  ), prepared as (
    select *, least(7200000, floor(extract(epoch from (created_at - started)) * 1000))::integer as elapsed_ms
    from authorized
  )
  select count(distinct id), max(elapsed_ms),
    jsonb_agg(jsonb_build_object('side', case when sender_id = auth.uid() then 0 else 1 end,
      'source', body, 'translation', translated, 'target', p_language, 'start_ms', elapsed_ms) order by ordinality)
    into authorized_count, elapsed, normalized
  from prepared;

  if authorized_count <> jsonb_array_length(p_messages) then raise exception 'Messages unavailable or not authorized'; end if;
  return public.puente_checkpoint_conversation(p_id, p_language, elapsed, normalized);
end;
$$;
revoke all on function public.puente_checkpoint_private_conversation(uuid,uuid,text,jsonb) from public, anon;
grant execute on function public.puente_checkpoint_private_conversation(uuid,uuid,text,jsonb) to authenticated;


commit;
