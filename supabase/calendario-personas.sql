-- Calendario: categorías, reuniones, archivos, base de voluntarios/funcionarios y horas de servicio.
-- Requiere calendario.sql, calendario-salidas.sql y perfiles.sql. Pegue todo en Supabase > SQL Editor > New query y pulse Run.
-- Se puede correr más de una vez.

-- 1. Detalles de reuniones y salidas (nivel, modalidad, instituciones, funcionarios, archivos)
alter table public.actividades add column if not exists detalles jsonb;

-- 2. Las Actividades Seccional (reuniones y salidas) solo las ve el equipo con sesión
drop policy if exists "ver actividades" on public.actividades;
drop policy if exists "publico ve servicios y eventos" on public.actividades;
create policy "publico ve servicios y eventos" on public.actividades for select to anon
  using (coalesce(tipo, '') not in ('reunion', 'salida'));
drop policy if exists "equipo ve todo" on public.actividades;
create policy "equipo ve todo" on public.actividades for select to authenticated using (true);

-- 3. Personas: voluntarios (los agregan los editores) y funcionarios (cada uno se agrega desde ⛑️ Mi perfil)
create table if not exists public.personas (
  id       uuid primary key default gen_random_uuid(),
  nombre   text not null check (length(nombre) between 1 and 120),
  tipo     text not null default 'voluntario' check (tipo in ('voluntario', 'funcionario')),
  doctipo  text default 'C.C.', docnum text, rh text, carne text, cel text, correo text,
  roles    text[] not null default '{}',     -- Socorrista, Aux. de enfermería, Médico, Conductor…
  activo   boolean not null default true,
  user_id  uuid unique references auth.users(id) on delete set null,   -- funcionario con cuenta
  creado   timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
alter table public.personas enable row level security;
revoke all on public.personas from anon;
grant select, insert, update, delete on public.personas to authenticated;
drop policy if exists "editores o yo ven personas" on public.personas;
create policy "editores o yo ven personas" on public.personas for select to authenticated
  using (true);   -- todo el equipo con sesión ve la lista (nunca el público)
drop policy if exists "editores o yo crean" on public.personas;
create policy "editores o yo crean" on public.personas for insert to authenticated
  with check (public.puede_calendario() or tipo = 'voluntario' or (user_id = auth.uid() and tipo = 'funcionario'));
drop policy if exists "editores o yo cambian" on public.personas;
create policy "editores o yo cambian" on public.personas for update to authenticated
  using (public.puede_calendario() or user_id = auth.uid() or tipo = 'voluntario')
  with check (public.puede_calendario() or tipo = 'voluntario' or (user_id = auth.uid() and tipo = 'funcionario'));
drop policy if exists "editores borran personas" on public.personas;
create policy "editores borran personas" on public.personas for delete to authenticated using (public.puede_calendario() or tipo = 'voluntario');

-- 4. Archivos privados (listas de asistencia, itinerarios): solo el equipo con sesión los abre
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('calendario-docs', 'calendario-docs', false, 10485760, array['application/pdf','image/jpeg','image/png','image/webp','image/heic'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "equipo ve documentos calendario" on storage.objects;
create policy "equipo ve documentos calendario" on storage.objects for select to authenticated using (bucket_id = 'calendario-docs');
drop policy if exists "editores suben documentos calendario" on storage.objects;
create policy "editores suben documentos calendario" on storage.objects for insert to authenticated with check (bucket_id = 'calendario-docs' and public.puede_calendario());
drop policy if exists "editores borran documentos calendario" on storage.objects;
create policy "editores borran documentos calendario" on storage.objects for delete to authenticated using (bucket_id = 'calendario-docs' and public.puede_calendario());
