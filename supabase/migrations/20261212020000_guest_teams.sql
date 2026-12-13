begin;
alter table public.connection_profiles add column photo text
 check(photo is null or (length(photo)<=65536 and photo ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+=*$'));
alter table public.puente_room_members add column guest_until timestamptz;
alter table puente_private.connection_invites add column allow_team_guests boolean not null default false;

create or replace function public.puente_room_member(p_room uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.puente_room_members m join public.puente_rooms r on r.id=m.room_id
 where m.room_id=p_room and m.user_id=auth.uid() and (
   (r.kind='connection' and (r.expires_at>now() or (r.expires_at is null and public.connection_permanent_user())))
   or (r.kind='team' and (r.expires_at is null or r.expires_at>now())
       and (m.guest_until>now() or (m.guest_until is null and public.connection_permanent_user())))
 ));
$$;

create function public.puente_guest_team(p_name text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); dest uuid; deadline timestamptz:=now()+interval '24 hours';
begin
 if actor is null or coalesce(length(btrim(p_name)),0) not between 1 and 80 then raise exception 'Invalid team'; end if;
 if not puente_private.connection_allow(actor,'create',date_trunc('day',now()),5)
 or not puente_private.connection_allow('00000000-0000-0000-0000-000000000000','create',date_trunc('hour',now()),240) then return null; end if;
 insert into public.puente_rooms(owner_id,name,kind,expires_at) values(actor,btrim(p_name),'team',deadline) returning id into dest;
 insert into public.puente_room_members(room_id,user_id,guest_until) values(dest,actor,deadline);
 return dest;
end;
$$;

create function public.puente_team_invite(p_room uuid,p_issue boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare deadline timestamptz; invitation uuid;
begin
 select least(expires_at,now()+interval '24 hours') into deadline from public.puente_rooms
 where id=p_room and kind='team' and owner_id=auth.uid() and public.puente_room_member(p_room) for update;
 if not found then raise exception 'Owner required'; end if;
 if p_issue and not puente_private.connection_allow(auth.uid(),'invite',date_trunc('minute',now()),4) then return null; end if;
 update puente_private.connection_invites set revoked_at=now() where room_id=p_room and revoked_at is null;
 if p_issue then
 insert into puente_private.connection_invites(room_id,expires_at,allow_team_guests)
 values(p_room,deadline,true) returning code into invitation;
 end if;
 return invitation;
end;
$$;

create function public.puente_join_team(p_code uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); dest uuid; permanent boolean:=public.connection_permanent_user(); deadline timestamptz;
begin
 if actor is null then raise exception 'Authentication required'; end if;
 if not puente_private.connection_allow(actor,'join',date_trunc('minute',now()),8) then return null; end if;
 select r.id,r.expires_at into dest,deadline from public.puente_rooms r
 join puente_private.connection_invites i on i.room_id=r.id
 where i.code=p_code and r.kind='team' for update of r;
 if not found or deadline<=clock_timestamp() or not exists(select from puente_private.connection_invites
 where code=p_code and revoked_at is null and expires_at>clock_timestamp() and (permanent or allow_team_guests)) then return null; end if;
 if public.puente_room_member(dest) then return dest; end if;
 insert into public.puente_room_members(room_id,user_id,guest_until)
 values(dest,actor,case when not permanent then least(deadline,now()+interval '24 hours') end)
 on conflict(room_id,user_id) do update set guest_until=excluded.guest_until;
 return dest;
end;
$$;
revoke all on function public.puente_guest_team(text),public.puente_join_team(uuid),public.puente_team_invite(uuid,boolean) from public,anon;
grant execute on function public.puente_guest_team(text),public.puente_join_team(uuid),public.puente_team_invite(uuid,boolean) to authenticated;
alter policy puente_permanent_task_writer on public.puente_room_tasks
 using (public.connection_permanent_user() or exists(select from public.puente_rooms r where r.id=room_id and r.kind='team' and public.puente_room_member(r.id))) with check (public.connection_permanent_user() or exists(select from public.puente_rooms r where r.id=room_id and r.kind='team' and public.puente_room_member(r.id)));
alter policy puente_permanent_shared_memory on public.puente_shared_memories
 using (public.connection_permanent_user() or exists(select from public.puente_rooms r where r.id=room_id and r.kind='team' and public.puente_room_member(r.id))) with check (public.connection_permanent_user() or exists(select from public.puente_rooms r where r.id=room_id and r.kind='team' and public.puente_room_member(r.id)));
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
  where (member.guest_until is null or member.guest_until>now()) and room.id = p_room and public.puente_room_member(p_room);
$$;

create or replace view public.puente_projects with (security_invoker=true) as
select r.id,r.name,r.owner_id,
 (select count(*) from public.puente_list_room_members(r.id)) as members,
 b.total,b.completed,greatest(r.created_at,b.changed,
 (select max(created_at) from public.puente_room_messages where room_id=r.id)) as activity,r.expires_at
from public.puente_rooms r cross join lateral (
 select count(*) filter(where kind='task') as total,count(*) filter(where kind='task' and done) as completed,
 max(coalesce(updated_at,created_at)) as changed from public.puente_room_tasks where room_id=r.id
) b where r.kind='team';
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
    notes=jsonb_build_object('project',jsonb_build_object('id',p_room,'name',(select name from public.puente_rooms where id=p_room))),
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

-- A new anonymous identity may read new personal copies for one day.
-- Existing rows and data already contributed to a project are unaffected.
alter table public.puente_sessions add column guest_until timestamptz;
create function puente_private.personal_deadline() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
   new.guest_until:=case when auth.uid() is not null and not public.connection_permanent_user()
     then now()+interval '24 hours' end;
 else
   new.guest_until:=old.guest_until;
 end if;
 return new;
end;
$$;
revoke all on function puente_private.personal_deadline() from public,anon,authenticated;
create trigger personal_deadline before insert or update on public.puente_sessions
 for each row execute function puente_private.personal_deadline();
create policy personal_guest_access on public.puente_sessions as restrictive for select to authenticated
 using (guest_until is null or guest_until>now() or public.connection_permanent_user());
commit;
