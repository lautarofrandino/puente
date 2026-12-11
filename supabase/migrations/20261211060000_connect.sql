begin;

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

commit;
