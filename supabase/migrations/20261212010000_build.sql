begin;
alter table public.puente_room_members add column if not exists display_name text check (length(display_name)<=40);
create or replace function public.puente_list_room_members(p_room uuid)
returns table(member_id uuid, room_role text, speaker_name text)
language sql stable security definer set search_path = ''
as $$
  select member.user_id, case when member.user_id = room.owner_id then 'owner' else 'member' end,
    coalesce(member.display_name,(select message.speaker_name from public.puente_room_messages as message
      where message.room_id = room.id and message.sender_id = member.user_id and message.speaker_name is not null
      order by message.created_at desc limit 1))
  from public.puente_room_members as member
  join public.puente_rooms as room on room.id = member.room_id
  where room.id = p_room and public.puente_room_member(p_room);
$$;

grant update(display_name) on public.puente_room_members to authenticated;
drop policy if exists team_alias on public.puente_room_members;
create policy team_alias on public.puente_room_members for update to authenticated
using (user_id=auth.uid() and exists(select from public.puente_rooms r where r.id=room_id and r.kind='team' and public.puente_room_member(r.id)));

alter table public.puente_room_tasks
 add column if not exists author_id uuid references auth.users(id) on delete set null,
 add column if not exists assigned_to uuid,
 add column if not exists due_on date,
 add column if not exists in_progress boolean not null default false,
 add column if not exists message_id uuid,
 add column if not exists updated_at timestamptz;
alter table public.puente_room_tasks alter column author_id set default auth.uid();
grant insert(message_id,assigned_to,due_on), update(body,assigned_to,due_on,in_progress)
 on public.puente_room_tasks to authenticated;

create or replace function public.puente_board_guard() returns trigger language plpgsql
set search_path='' as $$
begin
 if not exists(select from public.puente_rooms where id=new.room_id and kind='team') then
   raise exception 'team required';
 end if;
 if tg_op='UPDATE' and new.body is distinct from old.body and
    (auth.uid() is null or auth.uid() is distinct from old.author_id) then
   raise exception 'author required';
 end if;
 if new.kind='idea' and (new.done or new.in_progress or new.assigned_to is not null or new.due_on is not null) then
   raise exception 'invalid idea';
 end if;
 if new.assigned_to is not null and (tg_op='INSERT' or new.assigned_to is distinct from old.assigned_to)
   and not exists(select from public.puente_list_room_members(new.room_id) where member_id=new.assigned_to) then raise exception 'invalid member'; end if;
 if tg_op='INSERT' and new.message_id is not null and not exists(select from public.puente_room_messages
    where room_id=new.room_id and id=new.message_id) then raise exception 'invalid message'; end if;
 if new.done then new.in_progress=false; end if;
 new.updated_at=now();
 return new;
end $$;
drop trigger if exists puente_board_guard on public.puente_room_tasks;
create trigger puente_board_guard before insert or update of body,done,assigned_to,due_on,in_progress
 on public.puente_room_tasks for each row execute function public.puente_board_guard();

create or replace view public.puente_projects with (security_invoker=true) as
select r.id,r.name,r.owner_id,
 (select count(*) from public.puente_list_room_members(r.id)) as members,
 b.total,b.completed,greatest(r.created_at,b.changed,
 (select max(created_at) from public.puente_room_messages where room_id=r.id)) as activity
from public.puente_rooms r cross join lateral (
 select count(*) filter(where kind='task') as total,count(*) filter(where kind='task' and done) as completed,
 max(coalesce(updated_at,created_at)) as changed from public.puente_room_tasks where room_id=r.id
) b where r.kind='team';
revoke all on public.puente_projects from public,anon,authenticated;
grant select on public.puente_projects to authenticated;
commit;
