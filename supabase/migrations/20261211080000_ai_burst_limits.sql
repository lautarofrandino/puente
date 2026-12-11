begin;

create table if not exists puente_private.ai_user_bursts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_started timestamptz not null,
  hits integer not null
);
create table if not exists puente_private.ai_guest_burst (
  id boolean primary key check (id),
  window_started timestamptz not null,
  hits integer not null
);
alter table puente_private.ai_user_bursts enable row level security;
alter table puente_private.ai_guest_burst enable row level security;

create or replace function public.puente_consume_ai(p_operation text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  guest boolean := coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'true';
  today date := (now() at time zone 'utc')::date;
  minute_start timestamptz := date_trunc('minute', now());
  quota integer;
  used integer;
begin
  quota := case p_operation when 'live' then 5 when 'translate' then 15
    when 'summarize' then 10 when 'ask' then 20 when 'room_translate' then 100
    when 'room_summary' then 10 else 0 end;
  if caller is null or quota = 0 then return false; end if;

  insert into puente_private.ai_user_bursts as limits (user_id, window_started, hits)
    values (caller, minute_start, 1)
    on conflict (user_id) do update set window_started = minute_start,
      hits = case when limits.window_started = minute_start then limits.hits + 1 else 1 end
    where limits.window_started <> minute_start or limits.hits < 20
    returning hits into used;
  if used is null then return false; end if;

  if guest then
    insert into puente_private.ai_guest_burst as limits (id, window_started, hits)
      values (true, minute_start, 1)
      on conflict (id) do update set window_started = minute_start,
        hits = case when limits.window_started = minute_start then limits.hits + 1 else 1 end
      where limits.window_started <> minute_start or limits.hits < 120
      returning hits into used;
    if used is null then return false; end if;
  end if;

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
