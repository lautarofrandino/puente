-- Staging only. Supply three distinct anonymous staging auth.users IDs.
begin;
select set_config('guest_test.owner', '00000000-0000-4000-8000-000000000001', true);
select set_config('guest_test.peer', '00000000-0000-4000-8000-000000000002', true);
select set_config('guest_test.other', '00000000-0000-4000-8000-000000000003', true);

do $$
begin
  if (select count(*) from auth.users where id in (
    current_setting('guest_test.owner')::uuid, current_setting('guest_test.peer')::uuid,
    current_setting('guest_test.other')::uuid
  ) and is_anonymous) <> 3 then
    raise exception 'Set three distinct anonymous staging user IDs';
  end if;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('guest_test.owner'), 'role', 'authenticated', 'is_anonymous', true)::text, true);
with created as (select public.puente_create_temporary_connection('Guest acceptance') as result)
select set_config('guest_test.room', result ->> 'room', true), set_config('guest_test.code', result ->> 'code', true) from created;
with message as (
  insert into public.puente_room_messages(room_id, body, allow_memory)
  values (current_setting('guest_test.room')::uuid, 'Guest staging message', true)
  returning id
)
select set_config('guest_test.message', id::text, true) from message;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('guest_test.other'), 'role', 'authenticated', 'is_anonymous', true)::text, true);
do $$
begin
  if exists (select 1 from public.puente_room_messages where room_id = current_setting('guest_test.room')::uuid) then
    raise exception 'Guest outsider read the conversation';
  end if;
end;
$$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('guest_test.peer'), 'role', 'authenticated', 'is_anonymous', true)::text, true);
do $$
begin
  if public.puente_join_temporary_connection(current_setting('guest_test.code')::uuid)
    is distinct from current_setting('guest_test.room')::uuid then raise exception 'Guest failed to join'; end if;
  perform public.puente_acknowledge_connection(current_setting('guest_test.room')::uuid, array[current_setting('guest_test.message')::uuid]);
  if not exists (select 1 from public.puente_room_messages where id = current_setting('guest_test.message')::uuid) then
    raise exception 'Guest member could not read the message';
  end if;
  perform public.puente_save_private_conversation(current_setting('guest_test.room')::uuid, gen_random_uuid(), 'es',
    jsonb_build_array(jsonb_build_object('id', current_setting('guest_test.message'), 'translation', 'Mensaje de prueba')));
end;
$$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('guest_test.other'), 'role', 'authenticated', 'is_anonymous', true)::text, true);
do $$
begin
  if public.puente_join_temporary_connection(current_setting('guest_test.code')::uuid) is not null then
    raise exception 'A third guest joined';
  end if;
end;
$$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('guest_test.owner'), 'role', 'authenticated', 'is_anonymous', true)::text, true);
select public.puente_manage_temporary_invite(current_setting('guest_test.room')::uuid, false);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('guest_test.peer'), 'role', 'authenticated', 'is_anonymous', true)::text, true);
select public.connection_leave_room(current_setting('guest_test.room')::uuid);
do $$
begin
  if public.puente_join_temporary_connection(current_setting('guest_test.code')::uuid) is not null then
    raise exception 'Revoked invitation was accepted';
  end if;
end;
$$;

reset role;
update public.puente_rooms set expires_at = now() - interval '1 minute' where id = current_setting('guest_test.room')::uuid;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('guest_test.owner'), 'role', 'authenticated', 'is_anonymous', true)::text, true);
do $$
begin
  if public.puente_room_member(current_setting('guest_test.room')::uuid)
    or exists (select 1 from public.puente_room_messages where room_id = current_setting('guest_test.room')::uuid) then
    raise exception 'Expired conversation remained accessible';
  end if;
end;
$$;
rollback;
