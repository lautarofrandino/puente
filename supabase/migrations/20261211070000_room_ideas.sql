begin;

alter table public.puente_room_tasks add column if not exists kind text not null default 'task'
  check (kind in ('task', 'idea'));
grant insert (kind) on public.puente_room_tasks to authenticated;

commit;
