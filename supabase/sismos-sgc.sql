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

-- cada 10 minutos, llamar a la función (pg_cron + pg_net, incluidos en el plan gratis)
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule('sismos-sgc') where exists (select 1 from cron.job where jobname = 'sismos-sgc');
select cron.schedule('sismos-sgc', '*/10 * * * *', $$
  select net.http_post(url := 'https://hxwntvubhxahzsfhxgav.supabase.co/functions/v1/sismos-sgc',
                       headers := '{"Content-Type": "application/json"}'::jsonb, body := '{}'::jsonb,
                       timeout_milliseconds := 30000);
$$);

-- Para revisar si funciona (después de unos minutos):
--   select * from public.sismos_sgc_estado;          -- ok = true; si dice HTTP 403, el SGC no deja entrar a Supabase
--   select t, mag, place from public.sismos_sgc order by t desc limit 20;
