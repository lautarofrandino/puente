-- Staging only. Replace the three UUIDs with distinct verified staging auth.users IDs.
-- This test runs in a transaction and rolls back its fixtures.
begin;
select set_config('connection_test.owner', '00000000-0000-4000-8000-000000000001', true);
select set_config('connection_test.peer', '00000000-0000-4000-8000-000000000002', true);
select set_config('connection_test.outsider', '00000000-0000-4000-8000-000000000003', true);

do $$
begin
  if (select count(*) from auth.users where id in (
    current_setting('connection_test.owner')::uuid,
    current_setting('connection_test.peer')::uuid,
    current_setting('connection_test.outsider')::uuid
  ) and not coalesce(is_anonymous, false)) <> 3 then
    raise exception 'Set three distinct verified staging user IDs';
  end if;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('connection_test.owner'), 'role', 'authenticated')::text, true);
select set_config('connection_test.room', public.puente_create_connection('Connection staging acceptance')::text, true);
select set_config('connection_test.code', public.connection_issue_invite(current_setting('connection_test.room')::uuid)::text, true);
select set_config('connection_test.memory', gen_random_uuid()::text, true);
select public.connection_save_event(current_setting('connection_test.memory')::uuid, 'es', 'Hello', 'Hola',
  '[{"start_ms":0,"source":"Hello","translation":"Hola"}]'::jsonb, array[1000]);
insert into public.puente_shared_memories(room_id, title, summary)
  values (current_setting('connection_test.room')::uuid, 'Staging recap', 'A shared test summary.');
insert into public.puente_room_messages(room_id, body) values (current_setting('connection_test.room')::uuid, 'Connection staging fixture');

select set_config('request.jwt.claims', json_build_object('sub', current_setting('connection_test.outsider'), 'role', 'authenticated')::text, true);
do $$
begin
  if exists (select 1 from public.puente_room_messages where room_id = current_setting('connection_test.room')::uuid)
    or exists (select 1 from public.puente_sessions where id = current_setting('connection_test.memory')::uuid)
    or exists (select 1 from public.puente_segments where session_id = current_setting('connection_test.memory')::uuid)
    or exists (select 1 from public.puente_shared_memories where room_id = current_setting('connection_test.room')::uuid) then
    raise exception 'Cross-user RLS failed';
  end if;
end;
$$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('connection_test.peer'), 'role', 'authenticated')::text, true);
select public.connection_join_room(current_setting('connection_test.code')::uuid, 'connection');
do $$
begin
  if not exists (select 1 from public.puente_room_messages where room_id = current_setting('connection_test.room')::uuid) then
    raise exception 'Joined peer could not read the room';
  end if;
  if not exists (select 1 from public.puente_shared_memories where room_id = current_setting('connection_test.room')::uuid) then
    raise exception 'Joined peer could not read shared memory';
  end if;
  perform public.connection_leave_room(current_setting('connection_test.room')::uuid);
  if exists (select 1 from public.puente_room_messages where room_id = current_setting('connection_test.room')::uuid)
    or exists (select 1 from public.puente_shared_memories where room_id = current_setting('connection_test.room')::uuid) then
    raise exception 'Former member retained access';
  end if;
end;
$$;

reset role;
update puente_private.connection_invites set expires_at = clock_timestamp() - interval '1 second'
  where code = current_setting('connection_test.code')::uuid;
set local role authenticated;
do $$
begin
  begin
    perform public.connection_join_room(current_setting('connection_test.code')::uuid, 'connection');
    raise exception 'Expired invite unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm <> 'Invitation expired or unavailable' then raise; end if;
  end;
end;
$$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('connection_test.owner'), 'role', 'authenticated')::text, true);
do $$
begin
  if not exists (select 1 from public.puente_sessions where id = current_setting('connection_test.memory')::uuid and moments = array[1000]) then
    raise exception 'Saved moment could not be read';
  end if;
end;
$$;
rollback;
