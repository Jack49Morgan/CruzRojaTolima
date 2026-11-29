-- SAT Tolima: Planificación de operativo · APORTES DE CAMPO desde el enlace compartido.
-- Requiere operativos.sql. Pegue todo en Supabase > SQL Editor > New query y pulse "Run". Se puede correr más de una vez.
--
-- Cada enlace de solo lectura puede "permitir aportes de campo". Con eso, quien tiene el enlace (sin cuenta) puede:
--   · tomar fotos (se suben reducidas, ~300 KB, ubicadas con el GPS) que aparecen en el mapa de todos;
--   · marcar: persona fallecida, daño parcial de edificación, daño total de edificación;
--   · dejar un waypoint (punto con hora y nombre de dónde está en ese momento);
--   · compartir su ubicación: un punto por celular que se va actualizando, y su RECORRIDO (traza) para ver dónde estuvo a cada hora.
-- Solo el equipo con cuenta (puede_planificar) puede borrar aportes. Hay límites para evitar abusos:
--   30 aportes por celular por hora, 1.000 por enlace por día, nota de 300 caracteres, foto solo en <plan>/campo/.

alter table public.operativo_enlaces add column if not exists aportes boolean not null default false;

create table if not exists public.operativo_aportes (
  id           uuid primary key default gen_random_uuid(),
  operativo_id text not null references public.operativos(id) on delete cascade,
  token        text,                                   -- enlace con el que se hizo (se borra el enlace: queda el aporte)
  tipo         text not null check (tipo in ('foto','fallecido','dano_parcial','dano_total','ubicacion','waypoint')),
  lat          double precision not null check (lat between -90 and 90),
  lon          double precision not null check (lon between -180 and 180),
  precision_m  real,
  rumbo        real,
  nota         text check (length(nota) <= 300),
  autor        text check (length(autor) <= 60),
  foto         text,                                   -- ruta en el bucket operativos: <plan>/campo/<id>.jpg
  dispositivo  text not null check (length(dispositivo) between 8 and 40),
  creado       timestamptz not null default now(),
  actualizado  timestamptz not null default now()
);
-- (si ya había corrido este archivo antes: agregar el tipo waypoint)
alter table public.operativo_aportes drop constraint if exists operativo_aportes_tipo_check;
alter table public.operativo_aportes add constraint operativo_aportes_tipo_check
  check (tipo in ('foto','fallecido','dano_parcial','dano_total','ubicacion','waypoint'));
create index if not exists operativo_aportes_op on public.operativo_aportes(operativo_id, actualizado);
create unique index if not exists operativo_aportes_ubic on public.operativo_aportes(operativo_id, dispositivo) where tipo = 'ubicacion';
alter table public.operativo_aportes enable row level security;
drop policy if exists "planificadores" on public.operativo_aportes;
create policy "planificadores" on public.operativo_aportes for all to authenticated
  using (public.puede_planificar()) with check (public.puede_planificar());
grant select, insert, update, delete on public.operativo_aportes to authenticated;

-- lo que ve quien tiene el enlace: ahora también si el enlace acepta aportes
create or replace function public.operativo_compartido(t text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('plan', to_jsonb(o) - 'autor', 'vence', e.vence, 'aportes', e.aportes)
  from public.operativo_enlaces e join public.operativos o on o.id = e.operativo_id
  where e.token = t and length(t) >= 20 and (e.vence is null or e.vence > now());
$$;
revoke all on function public.operativo_compartido(text) from public;
grant execute on function public.operativo_compartido(text) to anon, authenticated;

-- enviar un aporte con el enlace
create or replace function public.operativo_aportar(t text, p_tipo text, p_lat double precision, p_lon double precision,
  p_precision real default null, p_rumbo real default null, p_nota text default null, p_autor text default null,
  p_foto text default null, p_dispositivo text default null) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare op text; nid uuid;
begin
  select e.operativo_id into op from public.operativo_enlaces e
   where e.token = t and length(t) >= 20 and e.aportes and (e.vence is null or e.vence > now());
  if op is null then raise exception 'Este enlace no acepta aportes de campo.'; end if;
  if p_dispositivo is null or length(p_dispositivo) < 8 then raise exception 'Falta el identificador del celular.'; end if;
  if p_foto is not null and (p_foto not like op || '/campo/%' or p_foto like '%..%') then raise exception 'Ruta de foto no válida.'; end if;
  if p_tipo = 'ubicacion' then
    insert into public.operativo_aportes as a (operativo_id, token, tipo, lat, lon, precision_m, autor, dispositivo)
    values (op, t, 'ubicacion', p_lat, p_lon, p_precision, left(p_autor, 60), p_dispositivo)
    on conflict (operativo_id, dispositivo) where tipo = 'ubicacion'
    do update set lat = excluded.lat, lon = excluded.lon, precision_m = excluded.precision_m, autor = excluded.autor, actualizado = now()
    returning a.id into nid;
    return nid;
  end if;
  if (select count(*) from public.operativo_aportes where dispositivo = p_dispositivo and tipo <> 'ubicacion' and creado > now() - interval '1 hour') >= 30
    then raise exception 'Demasiados aportes desde este celular. Espere un rato.'; end if;
  if (select count(*) from public.operativo_aportes where token = t and tipo <> 'ubicacion' and creado > now() - interval '1 day') >= 1000
    then raise exception 'Este enlace llegó al límite de aportes del día.'; end if;
  insert into public.operativo_aportes (operativo_id, token, tipo, lat, lon, precision_m, rumbo, nota, autor, foto, dispositivo)
  values (op, t, p_tipo, p_lat, p_lon, p_precision, p_rumbo, left(p_nota, 300), left(p_autor, 60), p_foto, p_dispositivo)
  returning id into nid;
  return nid;
end $$;
revoke all on function public.operativo_aportar(text, text, double precision, double precision, real, real, text, text, text, text) from public;
grant execute on function public.operativo_aportar(text, text, double precision, double precision, real, real, text, text, text, text) to anon, authenticated;

-- leer los aportes con el enlace (cada pocos segundos); las ubicaciones solo de la última hora
create or replace function public.operativo_aportes_de(t text, desde timestamptz default null) returns setof jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(a) - 'token' - 'dispositivo'
  from public.operativo_aportes a join public.operativo_enlaces e on e.operativo_id = a.operativo_id
  where e.token = t and length(t) >= 20 and (e.vence is null or e.vence > now())
    and (desde is null or a.actualizado > desde)
  order by a.actualizado;
$$;
revoke all on function public.operativo_aportes_de(text, timestamptz) from public;
grant execute on function public.operativo_aportes_de(text, timestamptz) to anon, authenticated;

-- fotos de campo: sin cuenta solo se pueden SUBIR (no cambiar ni borrar) a <plan>/campo/ de un plan con enlace que acepte aportes
create or replace function public.operativo_campo_permitido(ruta text) returns boolean
language sql stable security definer set search_path = public as $$
  select split_part(ruta, '/', 2) = 'campo' and ruta ~ '^[A-Za-z0-9_-]+/campo/[A-Za-z0-9_-]+\.jpg$'
     and exists (select 1 from public.operativo_enlaces e
                 where e.operativo_id = split_part(ruta, '/', 1) and e.aportes and (e.vence is null or e.vence > now()));
$$;
revoke all on function public.operativo_campo_permitido(text) from public;
grant execute on function public.operativo_campo_permitido(text) to anon, authenticated;

drop policy if exists "campo operativos" on storage.objects;
create policy "campo operativos" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'operativos' and public.operativo_campo_permitido(name));

-- recorridos: cada punto del GPS mientras la persona comparte su ubicación (persona = id de su fila "ubicacion")
create table if not exists public.operativo_trazas (
  id           bigint generated always as identity primary key,
  operativo_id text not null references public.operativos(id) on delete cascade,
  persona      uuid not null references public.operativo_aportes(id) on delete cascade,
  lat          double precision not null check (lat between -90 and 90),
  lon          double precision not null check (lon between -180 and 180),
  precision_m  real,
  momento      timestamptz not null,
  recibido     timestamptz not null default now()
);
create index if not exists operativo_trazas_op on public.operativo_trazas(operativo_id, recibido);
create index if not exists operativo_trazas_persona on public.operativo_trazas(persona, momento);
alter table public.operativo_trazas enable row level security;
drop policy if exists "planificadores" on public.operativo_trazas;
create policy "planificadores" on public.operativo_trazas for all to authenticated
  using (public.puede_planificar()) with check (public.puede_planificar());
grant select, insert, update, delete on public.operativo_trazas to authenticated;

-- enviar puntos del recorrido (también los guardados sin señal): p_puntos = [[lat, lon, precisión_m, epoch_ms], …]
-- actualiza la ubicación actual de la persona con el último punto
create or replace function public.operativo_trazar(t text, p_dispositivo text, p_autor text, p_puntos jsonb) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare op text; pid uuid; ult jsonb; n int;
begin
  select e.operativo_id into op from public.operativo_enlaces e
   where e.token = t and length(t) >= 20 and e.aportes and (e.vence is null or e.vence > now());
  if op is null then raise exception 'Este enlace no acepta aportes de campo.'; end if;
  if p_dispositivo is null or length(p_dispositivo) < 8 then raise exception 'Falta el identificador del celular.'; end if;
  n := jsonb_array_length(p_puntos);
  if n = 0 then return null; end if;
  if n > 500 then raise exception 'Demasiados puntos en un envío.'; end if;
  select p_puntos -> 0 into ult;
  select x into ult from jsonb_array_elements(p_puntos) x order by (x->>3)::bigint desc limit 1;
  insert into public.operativo_aportes as a (operativo_id, token, tipo, lat, lon, precision_m, autor, dispositivo, actualizado)
  values (op, t, 'ubicacion', (ult->>0)::float8, (ult->>1)::float8, (ult->>2)::real, left(p_autor, 60), p_dispositivo,
          least(now(), to_timestamp((ult->>3)::bigint / 1000.0)))
  on conflict (operativo_id, dispositivo) where tipo = 'ubicacion'
  do update set lat = excluded.lat, lon = excluded.lon, precision_m = excluded.precision_m, autor = excluded.autor,
                actualizado = greatest(a.actualizado, excluded.actualizado)
  returning a.id into pid;
  if (select count(*) from public.operativo_trazas where persona = pid and recibido > now() - interval '1 hour') + n > 3000
    then raise exception 'Demasiados puntos de recorrido desde este celular.'; end if;
  insert into public.operativo_trazas (operativo_id, persona, lat, lon, precision_m, momento)
  select op, pid, (x->>0)::float8, (x->>1)::float8, (x->>2)::real, least(now(), to_timestamp((x->>3)::bigint / 1000.0))
  from jsonb_array_elements(p_puntos) x
  where (x->>0)::float8 between -90 and 90 and (x->>1)::float8 between -180 and 180;
  return pid;
end $$;
revoke all on function public.operativo_trazar(text, text, text, jsonb) from public;
grant execute on function public.operativo_trazar(text, text, text, jsonb) to anon, authenticated;

-- leer los recorridos con el enlace (los puntos que llegaron después de "desde")
create or replace function public.operativo_trazas_de(t text, desde timestamptz default null) returns setof jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', z.id, 'persona', z.persona, 'lat', z.lat, 'lon', z.lon, 'precision_m', z.precision_m, 'momento', z.momento, 'recibido', z.recibido)
  from public.operativo_trazas z join public.operativo_enlaces e on e.operativo_id = z.operativo_id
  where e.token = t and length(t) >= 20 and (e.vence is null or e.vence > now())
    and (desde is null or z.recibido > desde)
  order by z.recibido, z.momento
  limit 20000;
$$;
revoke all on function public.operativo_trazas_de(text, timestamptz) from public;
grant execute on function public.operativo_trazas_de(text, timestamptz) to anon, authenticated;
