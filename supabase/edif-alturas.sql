-- SAT Tolima: alturas de edificaciones corregidas a mano (vista 3D de la Planificación de operativo).
-- Pegue todo este archivo en Supabase > SQL Editor > New query y pulse "Run". Se puede correr más de una vez.
--
-- Una fila por corrección: el punto (centro de la edificación que se tocó en 3D) y su altura real.
-- La vista 3D usa la corrección más reciente cuyo punto cae dentro de cada edificación, en lugar de la altura estimada.
-- Todos la ven; solo el equipo con sesión corrige. Cada persona puede borrar las suyas.

create table if not exists public.edif_alturas (
  id      bigint generated always as identity primary key,
  lat     double precision not null check (lat between -5 and 15),
  lon     double precision not null check (lon between -82 and -66),
  altura  real not null check (altura between 1 and 300),   -- metros
  pisos   smallint check (pisos between 1 and 90),           -- si la dieron en pisos
  autor   text not null default coalesce(auth.jwt()->>'email', ''),
  creado  timestamptz not null default now()
);
create index if not exists edif_alturas_ll on public.edif_alturas(lat, lon);

alter table public.edif_alturas enable row level security;
drop policy if exists "todos leen" on public.edif_alturas;
drop policy if exists "equipo corrige" on public.edif_alturas;
drop policy if exists "borra las suyas" on public.edif_alturas;
create policy "todos leen" on public.edif_alturas for select to anon, authenticated using (true);
create policy "equipo corrige" on public.edif_alturas for insert to authenticated with check (autor = coalesce(auth.jwt()->>'email', ''));
create policy "borra las suyas" on public.edif_alturas for delete to authenticated using (autor = coalesce(auth.jwt()->>'email', ''));
grant select on public.edif_alturas to anon, authenticated;
grant insert (lat, lon, altura, pisos), delete on public.edif_alturas to authenticated;
