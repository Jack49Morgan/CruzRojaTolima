-- Calendario de actividades (calendario.html).
-- Pegue todo esto en Supabase > SQL Editor > New query y pulse Run. Se puede correr más de una vez.
--
-- Quién puede crear, editar y borrar: solo los correos de public.calendario_editores.
-- Agregar un editor (después de crear el usuario en Authentication > Users):
--   insert into public.calendario_editores (user_id) select id from auth.users where email = 'correo@ejemplo.com' on conflict do nothing;
-- Quitar un editor:
--   delete from public.calendario_editores where user_id = (select id from auth.users where email = 'correo@ejemplo.com');
--
-- Quién puede ver: cualquiera con el enlace (solo lectura). Para que solo el equipo con sesión lo vea,
-- cambie "to anon, authenticated" por "to authenticated" en las dos políticas marcadas con (VER).

create table if not exists public.calendario_editores (
  user_id uuid primary key references auth.users(id) on delete cascade,
  creado  timestamptz not null default now()
);
alter table public.calendario_editores enable row level security;
revoke all on public.calendario_editores from anon, authenticated;

create or replace function public.puede_calendario() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.calendario_editores where user_id = auth.uid());
$$;
revoke all on function public.puede_calendario() from public, anon;
grant execute on function public.puede_calendario() to authenticated;

create table if not exists public.actividades (
  id          uuid primary key default gen_random_uuid(),
  titulo      text not null check (length(titulo) between 1 and 200),
  fecha       date not null,
  hora_inicio time,
  hora_salida time,            -- hora de salida de sede
  lugar       text,
  descripcion text,
  roles       jsonb not null default '[]'::jsonb,   -- [{"rol":"Médico","nombre":"…"}]
  voluntarios integer not null default 0 check (voluntarios between 0 and 10000),
  foto        text,            -- ruta en el bucket público "calendario"
  autor       text,
  creado_por  uuid default auth.uid(),
  creado      timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
create index if not exists actividades_fecha on public.actividades (fecha);
alter table public.actividades enable row level security;

grant select on public.actividades to anon, authenticated;
grant insert, update, delete on public.actividades to authenticated;

drop policy if exists "ver actividades" on public.actividades;
create policy "ver actividades" on public.actividades for select to anon, authenticated using (true);   -- (VER)
drop policy if exists "editores crean" on public.actividades;
create policy "editores crean" on public.actividades for insert to authenticated with check (public.puede_calendario());
drop policy if exists "editores cambian" on public.actividades;
create policy "editores cambian" on public.actividades for update to authenticated using (public.puede_calendario()) with check (public.puede_calendario());
drop policy if exists "editores borran" on public.actividades;
create policy "editores borran" on public.actividades for delete to authenticated using (public.puede_calendario());

-- Miniaturas: bucket público (las fotos se reducen a ~800 px antes de subirlas, ~100 KB cada una).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('calendario', 'calendario', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "calendario ver fotos" on storage.objects;
create policy "calendario ver fotos" on storage.objects for select to anon, authenticated using (bucket_id = 'calendario');   -- (VER)
drop policy if exists "calendario subir fotos" on storage.objects;
create policy "calendario subir fotos" on storage.objects for insert to authenticated with check (bucket_id = 'calendario' and public.puede_calendario());
drop policy if exists "calendario cambiar fotos" on storage.objects;
create policy "calendario cambiar fotos" on storage.objects for update to authenticated using (bucket_id = 'calendario' and public.puede_calendario());
drop policy if exists "calendario borrar fotos" on storage.objects;
create policy "calendario borrar fotos" on storage.objects for delete to authenticated using (bucket_id = 'calendario' and public.puede_calendario());

-- Editores iniciales: cambie los correos y corra estas líneas (la de socorrotolima después de crear ese usuario).
-- insert into public.calendario_editores (user_id) select id from auth.users where email = 'SU-CORREO@ejemplo.com' on conflict do nothing;
-- insert into public.calendario_editores (user_id) select id from auth.users where email = 'CORREO-SOCORROTOLIMA@ejemplo.com' on conflict do nothing;
