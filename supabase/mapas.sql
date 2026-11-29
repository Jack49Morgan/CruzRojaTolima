-- Mapas para compartir con el logo de Cruz Roja.
-- Al crear un enlace con "Incluir logo y nombre de Cruz Roja", el tablero guarda aquí solo la huella (SHA-256) del enlace.
-- Quien abre el enlace ve el logo únicamente si esa huella está registrada, así que nadie puede fabricar un mapa con el
-- logo sin haber iniciado sesión. No se guarda el contenido del mapa (sigue viajando dentro del enlace).
-- Pegue esto en Supabase > SQL Editor > New query y pulse Run.

create table if not exists public.mapas_compartidos (
  huella text primary key check (huella ~ '^[0-9a-f]{64}$'),
  titulo text,
  creado_por uuid default auth.uid(),
  creado timestamptz not null default now()
);
alter table public.mapas_compartidos enable row level security;

grant usage on schema public to anon;
grant select (huella) on public.mapas_compartidos to anon;
grant select, insert on public.mapas_compartidos to authenticated;

drop policy if exists "equipo registra" on public.mapas_compartidos;
drop policy if exists "todos verifican" on public.mapas_compartidos;
create policy "equipo registra" on public.mapas_compartidos for insert to authenticated with check (creado_por = auth.uid());
create policy "todos verifican" on public.mapas_compartidos for select to anon, authenticated using (true);

-- Para quitar el logo de un enlace ya enviado: delete from public.mapas_compartidos where titulo = '…';
