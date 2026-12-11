begin;

create table if not exists public.puente_segments (
  session_id uuid not null references public.puente_sessions(id) on delete cascade,
  position integer not null check (position >= 0),
  start_ms integer not null check (start_ms between 0 and 7200000),
  source text not null check (char_length(source) <= 90000),
  translation text not null check (char_length(translation) <= 90000),
  primary key (session_id, position)
);

alter table public.puente_segments enable row level security;
revoke all on public.puente_segments from anon, authenticated;
grant select, insert on public.puente_segments to authenticated;
drop policy if exists puente_segments_owner on public.puente_segments;
create policy puente_segments_owner on public.puente_segments for all to authenticated
  using (exists (
    select 1 from public.puente_sessions as session
    where session.id = session_id and session.owner_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.puente_sessions as session
    where session.id = session_id and session.owner_id = (select auth.uid())
  ));

create or replace function public.puente_save_session(
  p_id uuid, p_language text, p_source text, p_translation text, p_segments jsonb
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  created uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_segments is null or jsonb_typeof(p_segments) <> 'array' then raise exception 'Invalid segments'; end if;
  if jsonb_array_length(p_segments) not between 1 and 500 then raise exception 'Invalid segment count'; end if;

  insert into public.puente_sessions (id, language, source, translation)
    values (p_id, p_language, p_source, p_translation)
    on conflict (id) do nothing returning id into created;

  if created is not null then
    insert into public.puente_segments (session_id, position, start_ms, source, translation)
    select created, (segment.ordinality - 1)::integer, (segment.value ->> 'start_ms')::integer,
      segment.value ->> 'source', segment.value ->> 'translation'
    from jsonb_array_elements(p_segments) with ordinality as segment(value, ordinality);
  elsif not exists (
    select 1 from public.puente_sessions where id = p_id and owner_id = auth.uid()
  ) then
    raise exception 'Session unavailable';
  end if;
  return p_id;
end;
$$;
revoke all on function public.puente_save_session(uuid, text, text, text, jsonb) from public, anon;
grant execute on function public.puente_save_session(uuid, text, text, text, jsonb) to authenticated;

commit;
