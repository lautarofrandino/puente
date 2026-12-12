-- Staging only. Set three distinct verified staging auth.users IDs before running.
begin;
select set_config('puente_test.owner', '00000000-0000-4000-8000-000000000001', true);
select set_config('puente_test.peer', '00000000-0000-4000-8000-000000000002', true);
select set_config('puente_test.outsider', '00000000-0000-4000-8000-000000000003', true);

do $$
begin
  if (select count(*) from auth.users where id in (
    current_setting('puente_test.owner')::uuid, current_setting('puente_test.peer')::uuid,
    current_setting('puente_test.outsider')::uuid
  ) and not coalesce(is_anonymous, false)) <> 3 then
    raise exception 'Set three distinct verified staging user IDs';
  end if;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('puente_test.owner'), 'role', 'authenticated')::text, true);
select set_config('puente_test.room', public.puente_create_connection('Puente staging acceptance')::text, true);
select set_config('puente_test.invite', public.connection_issue_invite(current_setting('puente_test.room')::uuid)::text, true);
with sent as (
  insert into public.puente_room_messages(room_id, body, allow_memory)
  values (current_setting('puente_test.room')::uuid, 'Authorized test message', true),
    (current_setting('puente_test.room')::uuid, 'Private test message', false)
  returning id, allow_memory
)
select set_config('puente_test.allowed', max(id::text) filter (where allow_memory), true),
  set_config('puente_test.denied', max(id::text) filter (where not allow_memory), true)
from sent;
select public.puente_acknowledge_connection(current_setting('puente_test.room')::uuid, array[current_setting('puente_test.allowed')::uuid]);
do $$
begin
  if exists (select 1 from public.puente_connection_receipts where message_id = current_setting('puente_test.allowed')::uuid) then
    raise exception 'Sender acknowledged its own message';
  end if;
end;
$$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('puente_test.outsider'), 'role', 'authenticated')::text, true);
do $$
begin
  if exists (select 1 from public.puente_room_messages where room_id = current_setting('puente_test.room')::uuid) then
    raise exception 'Outsider read a private message';
  end if;
  begin
    perform public.puente_acknowledge_connection(current_setting('puente_test.room')::uuid, array[current_setting('puente_test.allowed')::uuid]);
    raise exception 'Outsider acknowledged a message';
  exception when raise_exception then
    if sqlerrm <> 'Conversation unavailable' then raise; end if;
  end;
end;
$$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('puente_test.peer'), 'role', 'authenticated')::text, true);
select public.connection_join_room(current_setting('puente_test.invite')::uuid, 'connection');
select public.puente_acknowledge_connection(current_setting('puente_test.room')::uuid, array[current_setting('puente_test.allowed')::uuid]);
select set_config('puente_test.memory', gen_random_uuid()::text, true);
do $$
begin
  begin
    perform public.puente_save_private_conversation(current_setting('puente_test.room')::uuid, gen_random_uuid(), 'es',
      jsonb_build_array(jsonb_build_object('id', current_setting('puente_test.denied'), 'translation', 'No autorizado')));
    raise exception 'Saved a message without consent';
  exception when raise_exception then
    if sqlerrm <> 'Messages unavailable or not authorized' then raise; end if;
  end;
  perform public.puente_save_private_conversation(current_setting('puente_test.room')::uuid, current_setting('puente_test.memory')::uuid, 'es',
    jsonb_build_array(jsonb_build_object('id', current_setting('puente_test.allowed'), 'translation', 'Mensaje autorizado')));
  if not exists (select 1 from public.puente_sessions where id = current_setting('puente_test.memory')::uuid
    and kind = 'conversation' and source = 'Authorized test message' and translation = 'Mensaje autorizado') then
    raise exception 'Authorized snapshot was not saved';
  end if;
end;
$$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('puente_test.owner'), 'role', 'authenticated')::text, true);
do $$
begin
  if not exists (select 1 from public.puente_connection_receipts where message_id = current_setting('puente_test.allowed')::uuid) then
    raise exception 'Sender did not receive acknowledgement';
  end if;
  if exists (select 1 from public.puente_sessions where id = current_setting('puente_test.memory')::uuid) then
    raise exception 'Sender read the recipient personal snapshot';
  end if;
end;
$$;
rollback;
