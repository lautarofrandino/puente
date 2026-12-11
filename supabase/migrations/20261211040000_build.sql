begin;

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

commit;
