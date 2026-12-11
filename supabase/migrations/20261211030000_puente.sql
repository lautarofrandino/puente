begin;

-- Use dedicated tables until the remote project's existing schema can be reviewed.
create table if not exists public.puente_sessions (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  language text not null check (language in ('en','es','pt','fr','de','it','ja','ko','zh')),
  source text not null check (char_length(source) <= 90000),
  translation text not null check (char_length(translation) <= 90000),
  notes jsonb check (notes is null or jsonb_typeof(notes) = 'object'),
  check (length(btrim(source)) + length(btrim(translation)) > 0)
);
create index if not exists puente_sessions_owner_history on public.puente_sessions (owner_id, created_at desc);
alter table public.puente_sessions enable row level security;
revoke all on public.puente_sessions from anon, authenticated;
grant select, insert, update, delete on public.puente_sessions to authenticated;
drop policy if exists puente_session_owner on public.puente_sessions;
create policy puente_session_owner on public.puente_sessions
  for all to authenticated using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create schema if not exists puente_private;
create table if not exists puente_private.rate_limits (
  user_id uuid not null references auth.users(id) on delete cascade,
  operation text not null,
  day date not null,
  hits integer not null,
  primary key (user_id, operation)
);
alter table puente_private.rate_limits enable row level security;

create or replace function public.puente_consume_ai(p_operation text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  today date := (now() at time zone 'utc')::date;
  quota integer;
  used integer;
begin
  quota := case p_operation when 'live' then 5 when 'translate' then 15
    when 'summarize' then 10 when 'ask' then 20 else 0 end;
  if caller is null or quota = 0 then return false; end if;

  insert into puente_private.rate_limits as limits (user_id, operation, day, hits)
    values (caller, p_operation, today, 1)
    on conflict (user_id, operation) do update set day = today,
      hits = case when limits.day = today then limits.hits + 1 else 1 end
    where limits.day <> today or limits.hits < quota
    returning hits into used;
  return used is not null;
end;
$$;
revoke all on function public.puente_consume_ai(text) from public, anon;
grant execute on function public.puente_consume_ai(text) to authenticated;

commit;
