-- Perfiles de las personas con cuenta (👤 Mi perfil en el Calendario) + día y hora de regreso de las actividades.
-- Pegue esto en Supabase > SQL Editor > New query y pulse Run. Se puede correr más de una vez. Requiere calendario.sql.
create table if not exists public.perfiles (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  nombre     text, rh text, doctipo text default 'C.C.', docnum text,
  cel        text, tel text, radio text, carne text,
  cargo      text, seccional text,
  actualizado timestamptz not null default now()
);
alter table public.perfiles enable row level security;
revoke all on public.perfiles from anon;
grant select, insert, update on public.perfiles to authenticated;
-- cada persona ve y cambia solo su propio perfil (documento, RH y teléfonos son datos personales)
drop policy if exists "ver mi perfil" on public.perfiles;
create policy "ver mi perfil" on public.perfiles for select to authenticated using (user_id = auth.uid());
drop policy if exists "crear mi perfil" on public.perfiles;
create policy "crear mi perfil" on public.perfiles for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "cambiar mi perfil" on public.perfiles;
create policy "cambiar mi perfil" on public.perfiles for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Día y hora de regreso en el calendario
alter table public.actividades add column if not exists fecha_regreso date;
alter table public.actividades add column if not exists hora_regreso time;
grant select (fecha_regreso, hora_regreso) on public.actividades to anon;
