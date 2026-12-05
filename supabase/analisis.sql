-- SAT Tolima: motor de análisis espacial (PostGIS) para la página Análisis (analisis.html).
-- Pegue todo este archivo en Supabase > SQL Editor > New query y pulse "Run". Se puede correr más de una vez.
-- Después, en GitHub > Actions > "Cargar datos de análisis (PostGIS)" pulse "Run workflow" para llenar las tablas
-- (edificaciones de Google Open Buildings, lugares de OpenStreetMap, municipios y veredas del DANE).
-- Espacio que ocupa en la base de datos: unos 60 MB de los 500 MB del plan gratuito.
-- Acceso: por ahora SOLO Jack (tabla public.analistas). El paso 0 lo agrega: es el administrador del tablero que no es
-- la cuenta de docencia. Para abrirlo a más personas, agréguelas con la línea comentada del final del paso 0.

-- 1. PostGIS (la extensión de mapas de PostgreSQL). En Supabase se instala en el esquema "extensions".
create extension if not exists postgis with schema extensions;

-- 0. Quién puede usar Análisis
create table if not exists public.analistas (
  user_id uuid primary key references auth.users(id) on delete cascade,
  creado  timestamptz not null default now()
);
alter table public.analistas enable row level security;
revoke all on public.analistas from anon, authenticated;
insert into public.analistas (user_id)
  select a.user_id from public.admins a join auth.users u on u.id = a.user_id
  where u.email not ilike 'docenciatolima@%'
on conflict do nothing;
-- Agregar a otra persona (con el correo con que inicia sesión en el tablero):
--   insert into public.analistas (user_id) select id from auth.users where email = 'correo@ejemplo.com' on conflict do nothing;
create or replace function public.puede_analizar() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.analistas where user_id = auth.uid());
$$;
revoke all on function public.puede_analizar() from public, anon;
grant execute on function public.puede_analizar() to authenticated;

-- 2. Tablas de referencia (solo las lee quien puede analizar; las llena la Action con la clave de servicio)
create table if not exists public.an_edificios (
  id       integer primary key,
  geom     extensions.geometry(Point, 4326) not null,   -- centro del techo
  area_m2  real not null,                                -- área del techo (Google Open Buildings)
  pob      real not null default 0,                      -- personas estimadas (GHS-POP 2025 repartida por área de techo)
  mun      text,                                         -- municipio
  vereda   text                                          -- vereda DANE 2020 (vacío = cabecera o centro poblado)
);
create index if not exists an_edificios_geom on public.an_edificios using gist (geom);

create table if not exists public.an_lugares (
  id      text primary key,                              -- id de OpenStreetMap (node/…, way/…)
  geom    extensions.geometry(Point, 4326) not null,
  cat     text not null,                                 -- educacion, salud, policia, bomberos, helipuerto, …
  nombre  text,
  tipo    text                                           -- etiqueta original de OSM (school, hospital, …)
);
create index if not exists an_lugares_geom on public.an_lugares using gist (geom);

create table if not exists public.an_unidades (
  id        text primary key,                            -- m:<n> municipio, v:<n> vereda
  tipo      text not null,                               -- municipio | vereda
  nombre    text not null,
  municipio text,
  pob       real,                                        -- población GHS-POP 2025
  geom      extensions.geometry(MultiPolygon, 4326) not null
);
create index if not exists an_unidades_geom on public.an_unidades using gist (geom);

alter table public.an_edificios enable row level security;
alter table public.an_lugares   enable row level security;
alter table public.an_unidades  enable row level security;
drop policy if exists "todos leen" on public.an_edificios;
drop policy if exists "todos leen" on public.an_lugares;
drop policy if exists "todos leen" on public.an_unidades;
drop policy if exists "analistas leen" on public.an_edificios;
drop policy if exists "analistas leen" on public.an_lugares;
drop policy if exists "analistas leen" on public.an_unidades;
create policy "analistas leen" on public.an_edificios for select to authenticated using (public.puede_analizar());
create policy "analistas leen" on public.an_lugares   for select to authenticated using (public.puede_analizar());
create policy "analistas leen" on public.an_unidades  for select to authenticated using (public.puede_analizar());
grant usage on schema public to authenticated, service_role;
grant usage on schema extensions to authenticated, service_role;
revoke all on public.an_edificios, public.an_lugares, public.an_unidades from anon;
grant select on public.an_edificios, public.an_lugares, public.an_unidades to authenticated;
grant all on public.an_edificios, public.an_lugares, public.an_unidades to service_role;

-- 3. Análisis de un área. "zona" es una geometría GeoJSON (Polygon o MultiPolygon, grados WGS84).
-- Devuelve edificaciones, población estimada, veredas tocadas y lugares de OSM dentro del área
-- (los eventos los cruza la página, que ya los tiene).
create or replace function public.analisis_area(zona jsonb)
returns jsonb language plpgsql stable security definer
set search_path = public, extensions as $$
declare
  g geometry; r jsonb;
begin
  if not public.puede_analizar() then raise exception 'Análisis está disponible solo para las cuentas autorizadas'; end if;
  g := ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(zona::text), 4326));
  if ST_Area(g::geography) > 3.0e10 then raise exception 'Área demasiado grande (máximo 30.000 km²)'; end if;
  with e as (select * from an_edificios where ST_Intersects(geom, g))
  select jsonb_build_object(
    'motor', 'postgis',
    'area_km2', round((ST_Area(g::geography) / 1e6)::numeric, 3),
    'edificios', (select jsonb_build_object('n', count(*), 'area', coalesce(round(sum(area_m2)), 0), 'pob', coalesce(round(sum(pob)), 0)) from e),
    'unidades', coalesce((select jsonb_agg(u order by u.n desc) from (
        select coalesce(vereda, '') vereda, mun, count(*) n, round(sum(pob)) pob from e group by vereda, mun) u), '[]'),
    'lugares', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'cat', l.cat, 'nombre', l.nombre, 'tipo', l.tipo,
        'lat', round(ST_Y(l.geom)::numeric, 5), 'lon', round(ST_X(l.geom)::numeric, 5)) order by l.cat, l.nombre)
        from an_lugares l where ST_Intersects(l.geom, g)), '[]')
  ) into r;
  return r;
end $$;

-- 4. Lista de edificaciones de un área (para exportar a Excel / EDAN). Máximo 20.000 filas.
create or replace function public.analisis_edificios(zona jsonb, limite int default 20000)
returns table (id integer, lat double precision, lon double precision, area_m2 real, pob real, mun text, vereda text)
language sql stable security definer set search_path = public, extensions as $$
  select e.id, ST_Y(e.geom), ST_X(e.geom), e.area_m2, e.pob, e.mun, e.vereda
  from an_edificios e
  where public.puede_analizar() and ST_Intersects(e.geom, ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(zona::text), 4326)))
  order by e.mun, e.vereda, e.id
  limit least(greatest(limite, 1), 20000)
$$;

-- 5. Edificaciones cerca de puntos (por ejemplo movimientos en masa): cuántas hay a menos de "metros" de cada punto.
-- "puntos" = [[lat, lon], …]. Útil para ver qué viviendas están cerca de deslizamientos históricos.
create or replace function public.analisis_cerca(puntos jsonb, metros real default 200)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  with p as (
    select ord, ST_SetSRID(ST_MakePoint((v->>1)::float8, (v->>0)::float8), 4326) g
    from jsonb_array_elements(puntos) with ordinality as t(v, ord)
    where public.puede_analizar()
  )
  select coalesce(jsonb_agg(jsonb_build_object('i', p.ord - 1, 'n', x.n, 'pob', x.pob) order by p.ord), '[]')
  from p cross join lateral (
    select count(*) n, coalesce(round(sum(e.pob)), 0) pob from an_edificios e
    where ST_DWithin(e.geom, p.g, metros / 100000.0)            -- filtro rápido con el índice (1° ≥ 100 km aquí)
      and ST_DWithin(e.geom::geography, p.g::geography, metros)
  ) x
$$;

revoke all on function public.analisis_area(jsonb), public.analisis_edificios(jsonb, int), public.analisis_cerca(jsonb, real) from public, anon;
grant execute on function public.analisis_area(jsonb) to authenticated;
grant execute on function public.analisis_edificios(jsonb, int) to authenticated;
grant execute on function public.analisis_cerca(jsonb, real) to authenticated;

-- Para quitarlo todo:
-- drop function if exists public.analisis_area(jsonb), public.analisis_edificios(jsonb, int), public.analisis_cerca(jsonb, real);
-- drop table if exists public.an_edificios, public.an_lugares, public.an_unidades, public.analistas;
-- drop function if exists public.puede_analizar();
