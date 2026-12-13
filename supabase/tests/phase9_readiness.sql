-- Read-only. Missing or partial installations should fail closed.
with checks(label,ready) as (
  select 'rpc '||signature,has_function_privilege('authenticated',to_regprocedure('public.'||signature),'execute')
    and not has_function_privilege('anon',to_regprocedure('public.'||signature),'execute')
  from (values ('puente_guest_team(text)'),('puente_team_invite(uuid,boolean)'),('puente_join_team(uuid)')) v(signature)
  union all
  select 'column '||tbl||'.'||col, exists(select from information_schema.columns
    where table_schema=sch and table_name=tbl and column_name=col)
  from (values ('public','connection_profiles','photo'),('public','puente_room_members','guest_until'),
    ('public','puente_sessions','guest_until'),('public','puente_projects','expires_at'),
    ('puente_private','connection_invites','allow_team_guests')) v(sch,tbl,col)
  union all
  select 'personal expiry trigger',exists(select from pg_trigger where tgrelid='public.puente_sessions'::regclass
    and tgname='personal_deadline' and tgenabled in ('O','A'))
  union all
  select 'personal access',exists(select from pg_policies where schemaname='public' and tablename='puente_sessions'
    and policyname='personal_guest_access' and permissive='RESTRICTIVE')
)
select label,coalesce(ready,false) as ready from checks order by label;
