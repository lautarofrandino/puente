begin;

alter table public.puente_sessions add column if not exists conversation_meta jsonb;
alter table public.puente_sessions add column if not exists checkpoint_size integer not null default 0;

create or replace function public.puente_checkpoint_conversation(
  p_id uuid, p_language text, p_duration_ms integer, p_segments jsonb
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  saved uuid;
  total integer;
  original text;
  translated text;
  participant_sides jsonb;
  receivers jsonb;
  origins jsonb;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_segments is null or jsonb_typeof(p_segments) <> 'array' then raise exception 'Invalid segments'; end if;
  total := jsonb_array_length(p_segments);
  if total not between 1 and 500 or pg_column_size(p_segments) > 500000
    or p_duration_ms is null or p_duration_ms not between 0 and 7200000 then
    raise exception 'Invalid conversation checkpoint';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_segments) entry
    where coalesce(entry->>'side', '') not in ('0', '1')
       or coalesce(entry->>'target', '') not in ('en','es','pt','fr','de','it','ja','ko','zh')
       or coalesce(entry->>'originalLanguage', 'en') not in ('en','es','pt','fr','de','it','ja','ko','zh')
       or coalesce(length(btrim(entry->>'source')), 0) < 1
       or coalesce(length(btrim(entry->>'translation')), 0) < 1
  ) then raise exception 'Invalid segment'; end if;

  select string_agg(value->>'source', E'\n' order by ordinality),
         string_agg(value->>'translation', E'\n' order by ordinality),
         jsonb_agg(distinct value->'side'),
         jsonb_agg(distinct value->'target'),
         coalesce(jsonb_agg(distinct value->'originalLanguage') filter (where value->>'originalLanguage' is not null), '[]'::jsonb)
    into original, translated, participant_sides, receivers, origins
    from jsonb_array_elements(p_segments) with ordinality;

  insert into public.puente_sessions as existing
    (id, owner_id, language, source, translation, kind, checkpoint_size, conversation_meta)
  values (p_id, auth.uid(), p_language, original, translated, 'conversation', total,
    jsonb_build_object('durationMs', p_duration_ms, 'participants', participant_sides, 'sourceLanguages', origins, 'targetLanguages', receivers))
  on conflict (id) do update set
    source = excluded.source, translation = excluded.translation, checkpoint_size = excluded.checkpoint_size,
    conversation_meta = excluded.conversation_meta
  where existing.owner_id = auth.uid() and existing.kind = 'conversation'
    and existing.checkpoint_size <= excluded.checkpoint_size
    and coalesce((existing.conversation_meta->>'durationMs')::integer, 0) <= p_duration_ms
  returning id into saved;

  if saved is null then
    if exists (select 1 from public.puente_sessions where id = p_id and owner_id = auth.uid() and kind = 'conversation') then
      return p_id;
    end if;
    raise exception 'Conversation unavailable';
  end if;

  insert into public.puente_segments (session_id, position, start_ms, source, translation)
  select saved, (ordinality - 1)::integer, (value->>'start_ms')::integer, value->>'source', value->>'translation'
    from jsonb_array_elements(p_segments) with ordinality
  on conflict (session_id, position) do nothing;
  return saved;
end;
$$;

revoke all on function public.puente_checkpoint_conversation(uuid,text,integer,jsonb) from public, anon;
grant execute on function public.puente_checkpoint_conversation(uuid,text,integer,jsonb) to authenticated;

commit;
