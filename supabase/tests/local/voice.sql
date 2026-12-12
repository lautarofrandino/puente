begin;
update auth.users set is_anonymous = false where id = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$
begin
  for i in 1..2 loop
    perform set_config('request.jwt.claims', json_build_object(
      'sub', '00000000-0000-4000-8000-00000000000' || i, 'role','authenticated','is_anonymous', i = 2)::text, true);
    if public.puente_consume_voice() is not true or public.puente_consume_ai('conversation_audio') is not true
      then raise exception 'Voice quota unavailable for test identity %', i; end if;
  end loop;
end;
$$;
rollback;
