begin;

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

commit;
