begin;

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

commit;
