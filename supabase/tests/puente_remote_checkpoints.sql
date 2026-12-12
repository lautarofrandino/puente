-- Staging only. Replace these IDs with two existing staging users.
begin;
select set_config('puente_remote_test.owner', '00000000-0000-4000-8000-000000000001', true);
select set_config('puente_remote_test.peer', '00000000-0000-4000-8000-000000000002', true);
select set_config('puente_remote_test.snapshot', gen_random_uuid()::text, true);
set local role authenticated;
select set_config('request.jwt.claims', json_build_object(
  'sub', current_setting('puente_remote_test.owner'), 'role', 'authenticated', 'is_anonymous', true)::text, true);
with created as (select public.puente_create_temporary_connection('Remote memory fixture') as result)
select set_config('puente_remote_test.room', result->>'room', true), set_config('puente_remote_test.code', result->>'code', true) from created;

with messages as (
  insert into public.puente_room_messages (room_id, body, allow_memory)
  values (current_setting('puente_remote_test.room')::uuid, 'Hola', true),
    (current_setting('puente_remote_test.room')::uuid, 'Private text', false)
  returning id, allow_memory
)
select set_config('puente_remote_test.allowed', max(id::text) filter (where allow_memory), true),
       set_config('puente_remote_test.denied', max(id::text) filter (where not allow_memory), true)
from messages;

select set_config('request.jwt.claims', json_build_object(
  'sub', current_setting('puente_remote_test.peer'), 'role', 'authenticated', 'is_anonymous', true)::text, true);
select public.puente_join_temporary_connection(current_setting('puente_remote_test.code')::uuid);

do $$
declare
  tested_room uuid := current_setting('puente_remote_test.room')::uuid;
  tested_snapshot uuid := current_setting('puente_remote_test.snapshot')::uuid;
  allowed jsonb := jsonb_build_array(jsonb_build_object('id', current_setting('puente_remote_test.allowed'), 'translation', 'Hello'));
  denied jsonb := jsonb_build_array(jsonb_build_object('id', current_setting('puente_remote_test.denied'), 'translation', 'Private text'));
begin
  perform public.puente_checkpoint_private_conversation(tested_room, tested_snapshot, 'en', allowed);
  perform public.puente_checkpoint_private_conversation(tested_room, tested_snapshot, 'en', allowed);
  begin
    perform public.puente_checkpoint_private_conversation(tested_room, tested_snapshot, 'en', allowed || denied);
    raise exception 'Checkpoint accepted unauthorized text';
  exception when raise_exception then
    if sqlerrm <> 'Messages unavailable or not authorized' then raise; end if;
  end;
  if (select count(*) from public.puente_segments where session_id = tested_snapshot) <> 1 then
    raise exception 'Checkpoint replay duplicated authorized text';
  end if;
end;
$$;

select set_config('request.jwt.claims', json_build_object(
  'sub', current_setting('puente_remote_test.owner'), 'role', 'authenticated', 'is_anonymous', true)::text, true);
do $$
begin
  if exists (select 1 from public.puente_sessions where id = current_setting('puente_remote_test.snapshot')::uuid) then
    raise exception 'A room participant read a different personal memory';
  end if;
end;
$$;
rollback;
