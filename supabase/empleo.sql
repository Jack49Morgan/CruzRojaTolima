-- SAT Tolima: pestaña 💼 Empleo de 📰 Convocatorias. Requiere convocatorias.sql.
-- Guarda los parámetros de búsqueda de cada cuenta (habilidades, lugares, vacantes guardadas). Son datos personales:
-- cada cuenta ve y cambia SOLO su propia fila, y ninguna otra (tampoco la llave pública) puede leerla.
-- Este archivo es público: no escriba aquí el perfil de nadie.
-- Pegue todo en Supabase > SQL Editor > New query y pulse "Run". Se puede correr más de una vez.
create table if not exists public.empleo_busqueda (
  user_id     uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  datos       jsonb not null default '{}'::jsonb check (jsonb_typeof(datos) = 'object' and pg_column_size(datos) < 500000),
  actualizado timestamptz not null default now()
);
alter table public.empleo_busqueda enable row level security;
revoke all on public.empleo_busqueda from anon, authenticated;
grant select, insert, update, delete on public.empleo_busqueda to authenticated;
drop policy if exists "solo mi busqueda" on public.empleo_busqueda;
create policy "solo mi busqueda" on public.empleo_busqueda for all to authenticated
  using (user_id = auth.uid() and public.puede_convocatorias())
  with check (user_id = auth.uid() and public.puede_convocatorias());
