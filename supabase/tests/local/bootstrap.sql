-- Disposable cluster only. Minimal SQL contracts for Auth and Realtime.
create schema auth;
create table auth.users(id uuid primary key, is_anonymous boolean not null default false);
insert into auth.users(id)
select ('00000000-0000-4000-8000-00000000000' || i)::uuid from generate_series(1,3) i;
create function auth.jwt() returns jsonb language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
  select (auth.jwt()->>'sub')::uuid
$$;
grant usage on schema auth to authenticated, anon;
create schema realtime;
create table realtime.messages(extension text);
alter table realtime.messages enable row level security;
create function realtime.topic() returns text language sql stable as $$
  select current_setting('realtime.topic', true)
$$;
create publication supabase_realtime;
