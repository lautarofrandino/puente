begin;

create or replace function public.puente_checkpoint_private_conversation(
  p_room uuid, p_id uuid, p_language text, p_messages jsonb
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  authorized_count integer;
  elapsed integer;
  normalized jsonb;
begin
  if not public.puente_room_member(p_room) or not exists (
    select 1 from public.puente_rooms where id = p_room and kind = 'connection'
  ) then raise exception 'Conversation unavailable'; end if;
  if p_messages is null or jsonb_typeof(p_messages) <> 'array' then raise exception 'Invalid messages'; end if;
  if jsonb_array_length(p_messages) not between 1 and 500 or pg_column_size(p_messages) > 500000 then
    raise exception 'Invalid message count';
  end if;

  with authorized as (
    select message.id, message.created_at, message.sender_id, message.body,
      btrim(entry.value->>'translation') as translated, entry.ordinality,
      min(message.created_at) over () as started
    from jsonb_array_elements(p_messages) with ordinality as entry(value, ordinality)
    join public.puente_room_messages message on message.id = (entry.value->>'id')::uuid
      and message.room_id = p_room and message.allow_memory
    where char_length(btrim(entry.value->>'translation')) between 1 and 2400
  ), prepared as (
    select *, least(7200000, floor(extract(epoch from (created_at - started)) * 1000))::integer as elapsed_ms
    from authorized
  )
  select count(distinct id), max(elapsed_ms),
    jsonb_agg(jsonb_build_object('side', case when sender_id = auth.uid() then 0 else 1 end,
      'source', body, 'translation', translated, 'target', p_language, 'start_ms', elapsed_ms) order by ordinality)
    into authorized_count, elapsed, normalized
  from prepared;

  if authorized_count <> jsonb_array_length(p_messages) then raise exception 'Messages unavailable or not authorized'; end if;
  return public.puente_checkpoint_conversation(p_id, p_language, elapsed, normalized);
end;
$$;
revoke all on function public.puente_checkpoint_private_conversation(uuid,uuid,text,jsonb) from public, anon;
grant execute on function public.puente_checkpoint_private_conversation(uuid,uuid,text,jsonb) to authenticated;

commit;
