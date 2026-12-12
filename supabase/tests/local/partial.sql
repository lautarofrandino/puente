alter table public.puente_rooms add column expires_at timestamptz;
insert into public.puente_rooms(owner_id, name) select id, 'original' from auth.users order by id limit 1;
insert into public.puente_room_tasks(room_id, body) select id, 'existing' from public.puente_rooms;
