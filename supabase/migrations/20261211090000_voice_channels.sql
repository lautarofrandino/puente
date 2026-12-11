begin;

alter table public.puente_room_messages add column if not exists channel text not null default 'general'
  check (channel in ('general', 'voice'));
alter table public.puente_room_messages add column if not exists speaker_name text
  check (speaker_name is null or char_length(btrim(speaker_name)) between 1 and 40);
grant insert (channel, speaker_name) on public.puente_room_messages to authenticated;

alter table public.puente_sessions add column if not exists kind text not null default 'event'
  check (kind in ('event', 'conversation', 'team'));

alter table public.puente_sessions add column if not exists room_context jsonb
  check (room_context is null or jsonb_typeof(room_context) = 'array');

create or replace function public.puente_save_room_memory(
  p_room uuid, p_id uuid, p_language text, p_source text, p_translation text, p_segments jsonb
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  room_kind text;
begin
  select kind into room_kind from public.puente_rooms where id = p_room;
  if not found then raise exception 'Room unavailable'; end if;
  perform public.puente_save_session(p_id, p_language, p_source, p_translation, p_segments);
  update public.puente_sessions
    set kind = case when room_kind = 'connection' then 'conversation' else 'team' end,
      room_context = (
        select coalesce(jsonb_agg(item), '[]'::jsonb)
        from (
          select kind, body, done from public.puente_room_tasks
          where room_id = p_room order by created_at desc limit 50
        ) as item
      )
    where id = p_id and owner_id = auth.uid();
  return p_id;
end;
$$;
revoke all on function public.puente_save_room_memory(uuid, uuid, text, text, text, jsonb) from public, anon;
grant execute on function public.puente_save_room_memory(uuid, uuid, text, text, text, jsonb) to authenticated;

do $$
begin
  if to_regclass('realtime.messages') is not null and to_regprocedure('realtime.topic()') is not null then
    execute 'drop policy if exists puente_presence_read on realtime.messages';
    execute 'drop policy if exists puente_presence_write on realtime.messages';
    execute $policy$
      create policy puente_presence_read on realtime.messages for select to authenticated
        using (extension = 'presence' and (
          case when (select realtime.topic()) ~ '^puente-presence:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
          then public.puente_room_member(substring((select realtime.topic()) from 17)::uuid)
          else false end
        ))
    $policy$;
    execute $policy$
      create policy puente_presence_write on realtime.messages for insert to authenticated
        with check (extension = 'presence' and (
          case when (select realtime.topic()) ~ '^puente-presence:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
          then public.puente_room_member(substring((select realtime.topic()) from 17)::uuid)
          else false end
        ))
    $policy$;
  end if;
end;
$$;

commit;
