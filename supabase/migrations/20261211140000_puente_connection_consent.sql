begin;

alter table public.puente_room_messages add column if not exists allow_memory boolean not null default false;
grant insert (allow_memory) on public.puente_room_messages to authenticated;

create table if not exists public.puente_connection_receipts (
  message_id uuid primary key references public.puente_room_messages(id) on delete cascade,
  received_at timestamptz not null default now()
);
alter table public.puente_connection_receipts enable row level security;
revoke all on public.puente_connection_receipts from public, anon, authenticated;
grant select on public.puente_connection_receipts to authenticated;

drop policy if exists puente_receipts_sender on public.puente_connection_receipts;
create policy puente_receipts_sender on public.puente_connection_receipts for select to authenticated
using (exists (
  select 1 from public.puente_room_messages m
  where m.id = message_id and m.sender_id = (select auth.uid())
));

create or replace function public.puente_acknowledge_connection(p_room uuid, p_ids uuid[])
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not public.connection_permanent_user()
    or not public.puente_room_member(p_room) or not exists (
      select 1 from public.puente_rooms where id = p_room and kind = 'connection'
    ) then raise exception 'Conversation unavailable'; end if;
  if coalesce(cardinality(p_ids), 0) not between 1 and 50 then raise exception 'Invalid messages'; end if;
  insert into public.puente_connection_receipts(message_id)
  select id from public.puente_room_messages
  where room_id = p_room and sender_id <> auth.uid() and id = any(p_ids)
  on conflict (message_id) do nothing;
end;
$$;
revoke all on function public.puente_acknowledge_connection(uuid, uuid[]) from public, anon;
grant execute on function public.puente_acknowledge_connection(uuid, uuid[]) to authenticated;

create or replace function public.puente_save_private_conversation(
  p_room uuid, p_id uuid, p_language text, p_messages jsonb
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  item_count integer;
  sources text;
  translations text;
  segments jsonb;
begin
  if not public.connection_permanent_user() or not exists (
    select 1 from public.puente_rooms where id = p_room and kind = 'connection'
  ) then raise exception 'Conversation unavailable'; end if;
  if p_messages is null or jsonb_typeof(p_messages) <> 'array' then raise exception 'Invalid messages'; end if;
  if jsonb_array_length(p_messages) not between 1 and 50 then raise exception 'Invalid message count'; end if;

  with authorized as (
    select m.id, m.created_at, m.body, btrim(item.translation) as translation,
      min(m.created_at) over () as started
    from jsonb_to_recordset(p_messages) as item(id uuid, translation text)
    join public.puente_room_messages m on m.id = item.id and m.room_id = p_room and m.allow_memory
    where char_length(btrim(item.translation)) between 1 and 2400
  )
  select count(distinct id),
    string_agg(body, E'\n' order by created_at, id),
    string_agg(translation, E'\n' order by created_at, id),
    jsonb_agg(jsonb_build_object('source', body, 'translation', translation,
      'start_ms', least(7200000, floor(extract(epoch from (created_at - started)) * 1000))) order by created_at, id)
  into item_count, sources, translations, segments
  from authorized;
  if item_count <> jsonb_array_length(p_messages) then raise exception 'Messages unavailable or not authorized'; end if;

  perform public.puente_save_session(p_id, p_language, sources, translations, segments);
  update public.puente_sessions set kind = 'conversation' where id = p_id and owner_id = auth.uid();
  return p_id;
end;
$$;
revoke all on function public.puente_save_private_conversation(uuid, uuid, text, jsonb) from public, anon;
grant execute on function public.puente_save_private_conversation(uuid, uuid, text, jsonb) to authenticated;

-- Keep the existing team memory path. Private snapshots must go through the consent check.
create or replace function public.puente_save_room_memory(
  p_room uuid, p_id uuid, p_language text, p_source text, p_translation text, p_segments jsonb
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
begin
  if not exists (select 1 from public.puente_rooms where id = p_room and kind = 'team') then
    raise exception 'Team unavailable';
  end if;
  perform public.puente_save_session(p_id, p_language, p_source, p_translation, p_segments);
  update public.puente_sessions set
    kind = 'team',
    room_context = (
      select coalesce(jsonb_agg(item), '[]'::jsonb) from (
        select case when is_decision then 'decision' else kind end as kind, body, done
        from public.puente_room_tasks where room_id = p_room order by created_at desc limit 50
      ) as item
    )
    where id = p_id and owner_id = auth.uid();
  return p_id;
end;
$$;

commit;
