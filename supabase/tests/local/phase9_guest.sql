-- Isolated test database only. Three existing synthetic anonymous users.
begin;
set local role authenticated;
do $$
declare
 a uuid:='00000000-0000-4000-8000-000000000001';
 b uuid:='00000000-0000-4000-8000-000000000002';
 c uuid:='00000000-0000-4000-8000-000000000003';
 team uuid; invite uuid; revoked uuid; task uuid; private_id uuid:=gen_random_uuid();
begin
 perform set_config('request.jwt.claims',json_build_object('sub',a,'is_anonymous',true)::text,true);
 if public.connection_permanent_user() then raise exception 'Expected temporary fixture'; end if;
 team:=public.puente_guest_team('Test');
 perform set_config('puente.test_team',team::text,true);
 if team is null or not exists(select from public.puente_projects where id=team and expires_at=now()+interval '24 hours')
 then raise exception 'Expected temporary team'; end if;
 revoked:=public.puente_team_invite(team,true);
 invite:=public.puente_team_invite(team,true);
 insert into public.puente_sessions(id,language,source,translation) values(private_id,'es','one','uno');
 if not exists(select from public.puente_sessions where id=private_id and guest_until=now()+interval '24 hours')
 then raise exception 'Personal deadline missing'; end if;
 perform set_config('request.jwt.claims',json_build_object('sub',b,'is_anonymous',true)::text,true);
 if public.puente_join_team(revoked) is not null then raise exception 'Revoked code accepted'; end if;
 if public.puente_join_team(invite) is distinct from team then raise exception 'Valid invite rejected'; end if;
 if exists(select from public.puente_sessions where id=private_id) then raise exception 'Personal copy exposed'; end if;
 insert into public.puente_room_messages(room_id,body) values(team,'Hola');
 insert into public.puente_room_tasks(room_id,body,kind) values(team,'Idea','idea');
 insert into public.puente_room_tasks(room_id,body,assigned_to) values(team,'Review',a) returning id into task;
 update public.puente_room_tasks set done=true where id=task;
 perform set_config('request.jwt.claims',json_build_object('sub',c,'is_anonymous',true)::text,true);
 if public.puente_room_member(team) or exists(select from public.puente_room_tasks where room_id=team)
 or exists(select from public.puente_room_messages where room_id=team) then raise exception 'Outside access'; end if;
 perform set_config('request.jwt.claims',json_build_object('sub',a,'is_anonymous',true)::text,true);
 if not exists(select from public.puente_room_tasks where id=task and done and assigned_to=a) then raise exception 'Sync failed'; end if;
 perform public.puente_remove_room_member(team,b);
 perform set_config('request.jwt.claims',json_build_object('sub',b,'is_anonymous',true)::text,true);
 if public.puente_room_member(team) then raise exception 'Revocation failed'; end if;
end;
$$;
-- Advance only the temporary team's deadline, without waiting a day.
reset role;
update public.puente_rooms set expires_at=now()-interval '1 second'
 where id=current_setting('puente.test_team')::uuid;
set local role authenticated;
do $$
declare team uuid:=current_setting('puente.test_team')::uuid;
begin
 perform set_config('request.jwt.claims',json_build_object(
   'sub','00000000-0000-4000-8000-000000000001','is_anonymous',true)::text,true);
 if public.puente_room_member(team) or exists(select from public.puente_projects where id=team)
 or exists(select from public.puente_room_messages where room_id=team)
 or exists(select from public.puente_room_tasks where room_id=team)
 then raise exception 'Expired team still visible to owner'; end if;
end;
$$;
rollback;
