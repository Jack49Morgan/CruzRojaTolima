-- SAT Tolima: sismos del Servicio Geológico Colombiano (SGC), magnitud 3.5 o más, Tolima y alrededores.
-- La función sismos-sgc (supabase/functions/sismos-sgc) lee el feed del SGC cada 10 minutos y guarda aquí los sismos;
-- el tablero los lee (lectura pública). Pegue todo en SQL Editor y pulse Run. Se puede correr más de una vez.

create table if not exists public.sismos_sgc (
  id text primary key,                 -- id del SGC, p. ej. SGC2026xmkwxi
  t timestamptz not null,              -- hora de origen (UTC)
  mag numeric(3,1) not null,
  mt text,                             -- tipo de magnitud
  lat double precision not null,
  lon double precision not null,
  dep numeric(6,1),                    -- profundidad, km
  place text,
  cerca text,                          -- municipios cercanos, según el SGC
  estado text,                         -- automatic / manual (revisado)
  sentido integer default 0,           -- reportes "¿Lo sintió?"
  actualizado timestamptz default now()
);
create index if not exists sismos_sgc_t on public.sismos_sgc (t desc);
alter table public.sismos_sgc enable row level security;
drop policy if exists "sismos_sgc lectura publica" on public.sismos_sgc;
create policy "sismos_sgc lectura publica" on public.sismos_sgc for select using (true);
grant select on public.sismos_sgc to anon, authenticated;

-- una sola fila: cuándo se revisó, si el SGC respondió y desde cuándo hay historia completa del SGC
create table if not exists public.sismos_sgc_estado (
  id integer primary key default 1 check (id = 1),
  revisado timestamptz,
  ultimo_ok timestamptz,
  ok boolean,
  mensaje text,
  desde timestamptz
);
alter table public.sismos_sgc_estado enable row level security;
drop policy if exists "sismos_sgc_estado lectura publica" on public.sismos_sgc_estado;
create policy "sismos_sgc_estado lectura publica" on public.sismos_sgc_estado for select using (true);
grant select on public.sismos_sgc_estado to anon, authenticated;

alter table public.sismos_sgc_estado add column if not exists via text;   -- computador / supabase

-- clave para que el computador en Colombia envíe el feed del SGC a la función (nadie más puede escribir sismos).
-- Sin políticas: solo la función (service_role) la lee. Cámbiela con: update public.sismos_sgc_config set token = '...';
create table if not exists public.sismos_sgc_config (
  id integer primary key default 1 check (id = 1),
  token text not null
);
alter table public.sismos_sgc_config enable row level security;
insert into public.sismos_sgc_config (id, token) values (1, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')) on conflict (id) do nothing;

-- la función escribe con service_role (en proyectos nuevos las tablas no le dan permisos solas)
grant all on public.sismos_sgc, public.sismos_sgc_estado, public.sismos_sgc_config to service_role;

-- El SGC responde HTTP 403 a los servidores de Supabase (2026-11-29), así que la función ya no se llama sola:
-- el computador en Colombia le envía el feed cada 10 minutos (tools/sismos-sgc-mac.sh). Se quita la tarea anterior.
create extension if not exists pg_cron;
select cron.unschedule('sismos-sgc') where exists (select 1 from cron.job where jobname = 'sismos-sgc');

-- La clave para el computador:
--   select token from public.sismos_sgc_config;
-- Para revisar si funciona (después de unos minutos):
--   select * from public.sismos_sgc_estado;          -- ok = true; si dice HTTP 403, el SGC no deja entrar a Supabase
--   select t, mag, place from public.sismos_sgc order by t desc limit 20;
