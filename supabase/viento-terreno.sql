-- SAT Tolima: viento en el terreno (WindNinja) y riesgo de propagación para Eventos "Incendio forestal".
-- Pegue todo este archivo en Supabase > SQL Editor > New query y pulse "Run". Se puede correr más de una vez.
-- Requiere schema.sql (tabla incidentes).
--
-- Una fila por evento. El tablero la crea o la marca "pendiente" (botón 🌬 Viento en el terreno); el GitHub Action
-- "Viento en el terreno (WindNinja)" la recoge, corre WindNinja y escribe el resultado. Mientras el evento siga Activo,
-- el Action la vuelve a calcular cada 3 h con el pronóstico nuevo.

create table if not exists public.viento_terreno (
  incidente_id text primary key references public.incidentes(id) on delete cascade,
  lat          double precision not null,
  lon          double precision not null,
  radio_km     real not null default 5,               -- área de 2×radio de lado
  estado       text not null default 'pendiente',     -- pendiente, corriendo, listo, error
  pedido       timestamptz not null default now(),
  pedido_por   text,
  corrido      timestamptz,
  mensaje      text,                                  -- error, si lo hubo
  resultado    jsonb                                  -- flechas, riesgo por hora, pendiente, combustible (≈ 250 KB)
);

-- ¿el evento es de práctica? (la misma función de practica.sql; se crea aquí por si esa no se ha corrido)
create or replace function public.es_practica(inc_id text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (datos->>'practica')::boolean from public.incidentes where id = inc_id), false);
$$;
revoke all on function public.es_practica(text) from public;
grant execute on function public.es_practica(text) to anon, authenticated;

alter table public.viento_terreno enable row level security;
drop policy if exists "equipo lee" on public.viento_terreno;
drop policy if exists "equipo pide" on public.viento_terreno;
drop policy if exists "equipo vuelve a pedir" on public.viento_terreno;
drop policy if exists "publico lee" on public.viento_terreno;
create policy "equipo lee" on public.viento_terreno for select to authenticated using (true);
create policy "equipo pide" on public.viento_terreno for insert to authenticated with check (estado = 'pendiente');
create policy "equipo vuelve a pedir" on public.viento_terreno for update to authenticated using (true) with check (estado = 'pendiente');
-- la vista pública ve el viento de los eventos reales (no los de práctica), igual que los eventos
create policy "publico lee" on public.viento_terreno for select to anon using (not public.es_practica(incidente_id));

-- el equipo solo escribe el pedido; el resultado lo escribe el Action (llave de servicio)
grant select on public.viento_terreno to authenticated, anon;
grant insert (incidente_id, lat, lon, radio_km, estado, pedido, pedido_por) on public.viento_terreno to authenticated;
grant update (incidente_id, lat, lon, radio_km, estado, pedido, pedido_por) on public.viento_terreno to authenticated;

