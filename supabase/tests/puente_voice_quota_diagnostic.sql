-- Run through the SQL Editor in staging. All test quota writes are rolled back.
begin;

with functions(name, oid) as (
  values ('puente_consume_ai(text)', to_regprocedure('public.puente_consume_ai(text)')),
         ('puente_consume_voice()', to_regprocedure('public.puente_consume_voice()'))
)
select functions.name, functions.oid is not null as exists,
       proc.prosecdef as security_definer,
       proc.prosrc like '%''speech''%' as mentions_speech,
       has_function_privilege('anon', functions.oid, 'execute') as anon_execute,
       has_function_privilege('authenticated', functions.oid, 'execute') as authenticated_execute
from functions left join pg_proc proc on proc.oid = functions.oid;

with tables(name, oid) as (
  values ('rate_limits', to_regclass('puente_private.rate_limits')),
         ('ai_user_bursts', to_regclass('puente_private.ai_user_bursts')),
         ('ai_guest_burst', to_regclass('puente_private.ai_guest_burst'))
)
select tables.name, tables.oid is not null as exists, relation.relrowsecurity as rls_enabled
from tables left join pg_class relation on relation.oid = tables.oid;

do $$
declare
  guest boolean;
  caller uuid;
  allowed boolean;
  cause text;
  description text;
begin
  foreach guest in array array[true, false] loop
    select id into caller from auth.users
      where coalesce(is_anonymous, false) = guest order by created_at desc limit 1;
    if caller is null then
      raise notice 'No test user found with is_anonymous=%', guest;
      continue;
    end if;
    perform set_config('request.jwt.claim.sub', caller::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object(
      'sub', caller, 'role', 'authenticated', 'is_anonymous', guest)::text, true);
    set local role authenticated;
    begin
      select public.puente_consume_voice() into allowed;
      raise notice 'is_anonymous=%: allowed=%', guest, allowed;
    exception when others then
      get stacked diagnostics cause = returned_sqlstate, description = message_text;
      raise notice 'is_anonymous=%: SQLSTATE % · %', guest, cause, description;
    end;
    reset role;
  end loop;
end;
$$;

rollback;
