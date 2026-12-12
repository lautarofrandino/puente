begin;

create table if not exists public.puente_preferences (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  preferences jsonb not null,
  check (jsonb_typeof(preferences) = 'object' and pg_column_size(preferences) <= 4096)
);
alter table public.puente_preferences enable row level security;
revoke all on public.puente_preferences from public, anon, authenticated;
grant select, insert, update on public.puente_preferences to authenticated;
drop policy if exists puente_preferences_owner on public.puente_preferences;
create policy puente_preferences_owner on public.puente_preferences for all to authenticated
  using (user_id = (select auth.uid()) and public.connection_permanent_user())
  with check (user_id = (select auth.uid()) and public.connection_permanent_user());

commit;
