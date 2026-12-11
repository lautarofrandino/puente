begin;

alter table public.puente_sessions add column if not exists moments integer[] not null default '{}'
  check (cardinality(moments) <= 50 and (cardinality(moments) = 0 or
    (0 <= all(moments) and 7200000 >= all(moments) and array_position(moments, null) is null)));

alter table public.puente_room_tasks add column if not exists is_decision boolean not null default false
  check (not is_decision or kind = 'idea');
grant insert (is_decision) on public.puente_room_tasks to authenticated;

create or replace function public.puente_save_room_memory(
  p_room uuid, p_id uuid, p_language text, p_source text, p_translation text, p_segments jsonb
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare room_kind text;
begin
  select kind into room_kind from public.puente_rooms where id = p_room;
  if not found then raise exception 'Room unavailable'; end if;
  perform public.puente_save_session(p_id, p_language, p_source, p_translation, p_segments);
  update public.puente_sessions set
    kind = case when room_kind = 'connection' then 'conversation' else 'team' end,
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

create or replace function public.connection_save_event(
  p_id uuid, p_language text, p_source text, p_translation text, p_segments jsonb, p_moments integer[]
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
begin
  perform public.puente_save_session(p_id, p_language, p_source, p_translation, p_segments);
  update public.puente_sessions set moments = p_moments where id = p_id and owner_id = auth.uid();
  return p_id;
end;
$$;
revoke all on function public.connection_save_event(uuid, text, text, text, jsonb, integer[]) from public, anon;
grant execute on function public.connection_save_event(uuid, text, text, text, jsonb, integer[]) to authenticated;

commit;
