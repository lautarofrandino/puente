begin;

-- The separate RPC makes a missing deployment distinguishable from an exhausted budget.
create or replace function public.puente_consume_voice()
returns boolean language sql security invoker set search_path = ''
as $$ select public.puente_consume_ai('speech'); $$;

revoke all on function public.puente_consume_voice() from public, anon;
grant execute on function public.puente_consume_voice() to authenticated;

commit;
