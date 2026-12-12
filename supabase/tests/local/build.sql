-- Disposable cluster only, three bootstrap identities.
begin;
set local role authenticated;
do $$
declare
 owner_id uuid := '00000000-0000-4000-8000-000000000001';
 peer uuid := '00000000-0000-4000-8000-000000000002';
 outsider uuid := '00000000-0000-4000-8000-000000000003';
 project uuid; other uuid; invite uuid; idea uuid; task uuid; msg uuid; outside_msg uuid;
begin
 perform set_config('request.jwt.claims',json_build_object('sub',owner_id)::text,true);
 project:=public.puente_create_room('Design');
 other:=public.puente_create_room('Other');
 invite:=public.connection_issue_invite(project);
 insert into public.puente_room_messages(room_id,body) values(other,'private to other') returning id into outside_msg;
 insert into public.puente_room_messages(room_id,body) values(project,'Hola') returning id into msg;
 insert into public.puente_room_tasks(room_id,body,kind,message_id) values(project,'Plan','idea',msg) returning id into idea;
 begin
  insert into public.puente_room_tasks(room_id,body,message_id) values(project,'Bad link',outside_msg);
  raise exception 'accepted cross-project link';
 exception when raise_exception then if sqlerrm <> 'invalid message' then raise; end if; end;
 perform set_config('request.jwt.claims',json_build_object('sub',peer)::text,true);
 if public.connection_join_room(invite,'team') is distinct from project then raise exception 'join failed'; end if;
 update public.puente_room_members set display_name='Ana' where room_id=project;
 if not exists(select from public.puente_room_tasks where id=idea and author_id=owner_id and message_id=msg) then raise exception 'missing idea'; end if;
 begin
  update public.puente_room_tasks set body='Changed' where id=idea;
  raise exception 'accepted unauthorized edit';
 exception when raise_exception then if sqlerrm <> 'author required' then raise; end if; end;
 insert into public.puente_room_tasks(room_id,body,assigned_to,due_on) values(project,'Review',owner_id,current_date) returning id into task;
 begin
  update public.puente_room_tasks set assigned_to=outsider where id=task;
  raise exception 'assigned outsider';
 exception when raise_exception then if sqlerrm <> 'invalid member' then raise; end if; end;
 update public.puente_room_tasks set in_progress=true where id=task;
 perform set_config('request.jwt.claims',json_build_object('sub',owner_id)::text,true);
 if not exists(select from public.puente_room_tasks where id=task and in_progress and due_on=current_date and assigned_to=auth.uid()) then raise exception 'missing update'; end if;
 update public.puente_room_tasks set done=true where id=task;
 if not exists(select from public.puente_projects where id=project and members=2 and completed=1 and total=1) then raise exception 'bad overview'; end if;
 perform set_config('request.jwt.claims',json_build_object('sub',outsider)::text,true);
 if exists(select from public.puente_projects where id=project) or exists(select from public.puente_room_tasks where room_id=project)
 or exists(select from public.puente_list_room_members(project)) or exists(select from public.puente_room_messages where id=msg)
 then raise exception 'outsider read project'; end if;
end $$;
rollback;
