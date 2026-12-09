-- SAT Tolima: ⛰️ deslizamientos por lluvia (TRIGRS, USGS) en la Planificación de operativo.
-- Pegue todo este archivo en Supabase > SQL Editor > New query y pulse "Run". Se puede correr más de una vez.
-- Requiere viento-terreno.sql (función es_practica) o practica.sql.
--
-- Una fila por plan (incidente_id = el evento vinculado al plan o "op-<id del plan>"). La Planificación la crea o la marca
-- "pendiente" (⛰️ Deslizamientos > Calcular); el GitHub Action "Deslizamientos por lluvia (TRIGRS)" la recoge, corre TRIGRS y
-- escribe el resultado, y la vuelve a calcular cada 6 h durante las 24 h siguientes con el pronóstico nuevo.

create table if not exists public.deslizamiento_trigrs (
  incidente_id text primary key,                     -- clave: id del evento vinculado o "op-<id del plan>"
  lat          double precision not null,
  lon          double precision not null,
  radio_km     real not null default 3,               -- área de 2×radio de lado
  estado       text not null default 'pendiente',     -- pendiente, corriendo, listo, error, cancelado
  pedido       timestamptz not null default now(),
  pedido_por   text,
  corrido      timestamptz,
  mensaje      text,                                  -- error, si lo hubo
  resultado    jsonb                                  -- factor de seguridad y probabilidad de falla por hora, pendiente, suelo
);

-- ¿el evento es de práctica? (la misma función de practica.sql y viento-terreno.sql)
create or replace function public.es_practica(inc_id text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (datos->>'practica')::boolean from public.incidentes where id = inc_id), false);
$$;
revoke all on function public.es_practica(text) from public;
grant execute on function public.es_practica(text) to anon, authenticated;

alter table public.deslizamiento_trigrs enable row level security;
drop policy if exists "equipo lee" on public.deslizamiento_trigrs;
drop policy if exists "equipo pide" on public.deslizamiento_trigrs;
drop policy if exists "equipo vuelve a pedir" on public.deslizamiento_trigrs;
drop policy if exists "publico lee" on public.deslizamiento_trigrs;
create policy "equipo lee" on public.deslizamiento_trigrs for select to authenticated using (true);
create policy "equipo pide" on public.deslizamiento_trigrs for insert to authenticated with check (estado = 'pendiente');
-- volver a pedir (otra área) o cancelar el cálculo en curso
create policy "equipo vuelve a pedir" on public.deslizamiento_trigrs for update to authenticated using (true) with check (estado in ('pendiente', 'cancelado'));
-- un plan compartido por enlace (sin sesión) también ve el resultado; nunca el de un evento de práctica
create policy "publico lee" on public.deslizamiento_trigrs for select to anon using (not public.es_practica(incidente_id));

-- el equipo solo escribe el pedido; el resultado lo escribe el Action (llave de servicio)
grant select on public.deslizamiento_trigrs to authenticated, anon;
grant insert (incidente_id, lat, lon, radio_km, estado, pedido, pedido_por) on public.deslizamiento_trigrs to authenticated;
grant update (incidente_id, lat, lon, radio_km, estado, pedido, pedido_por) on public.deslizamiento_trigrs to authenticated;

-- el GitHub Action entra con la clave service_role: en proyectos nuevos de Supabase esa clave no recibe permisos sola
grant select, insert, update, delete on public.deslizamiento_trigrs to service_role;
grant select on public.incidentes to service_role;
