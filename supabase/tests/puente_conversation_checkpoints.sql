-- Use two distinct test identities already present in the staging auth.users table.
begin;
select set_config('puente_checkpoint_test.owner', '00000000-0000-4000-8000-000000000001', true);
select set_config('puente_checkpoint_test.other', '00000000-0000-4000-8000-000000000002', true);
select set_config('puente_checkpoint_test.session', gen_random_uuid()::text, true);
set local role authenticated;

select set_config('request.jwt.claims', json_build_object(
  'sub', current_setting('puente_checkpoint_test.owner'), 'role', 'authenticated', 'is_anonymous', true)::text, true);

do $$
declare
  checked_session uuid := current_setting('puente_checkpoint_test.session')::uuid;
  first jsonb := '[{"side":0,"source":"Hola","translation":"Hello","target":"en","originalLanguage":"es","start_ms":0}]';
  second jsonb := '[{"side":1,"source":"Thank you","translation":"Gracias","target":"es","originalLanguage":"en","start_ms":1500}]';
begin
  perform public.puente_checkpoint_conversation(checked_session, 'es', 1000, first);
  perform public.puente_checkpoint_conversation(checked_session, 'es', 2500, first || second);
  perform public.puente_checkpoint_conversation(checked_session, 'es', 2500, first || second);
  perform public.puente_checkpoint_conversation(checked_session, 'es', 1000, first);
  if (select count(*) from public.puente_segments s where s.session_id = checked_session) <> 2 then
    raise exception 'Checkpoint replay or reordering changed segment count';
  end if;
  if not exists (select 1 from public.puente_sessions s where s.id = checked_session and s.checkpoint_size = 2
    and s.conversation_meta->>'durationMs' = '2500') then raise exception 'Checkpoint was regressed'; end if;
end;
$$;

select set_config('request.jwt.claims', json_build_object(
  'sub', current_setting('puente_checkpoint_test.other'), 'role', 'authenticated')::text, true);

do $$
begin
  if exists (select 1 from public.puente_sessions where id = current_setting('puente_checkpoint_test.session')::uuid)
    or exists (select 1 from public.puente_segments where session_id = current_setting('puente_checkpoint_test.session')::uuid) then
    raise exception 'A different identity could read authorized conversation text';
  end if;
end;
$$;

rollback;
