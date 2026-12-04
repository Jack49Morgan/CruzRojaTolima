-- Predeberes (inspección preoperacional diaria) y ficha de cada vehículo: placa, SOAT, revisión tecnomecánica y
-- cambio de aceite, con aviso cuando faltan 2 semanas.
-- Pegue esto en Supabase > SQL Editor > New query y pulse Run. Se puede correr más de una vez. Requiere ubicaciones.sql.
--
-- Quién puede cambiar la ficha (placa, fechas) y poner el kilometraje a mano: las cuentas de public.admins
-- (los coordinadores). Agregar una cuenta (con el correo con que inicia sesión en el tablero):
--   insert into public.admins (user_id) select id from auth.users where email = 'correo@cruzrojacolombiana.org' on conflict do nothing;

-- Coordinadores de la Seccional (cada cuenta debe haber iniciado sesión una vez en el tablero para existir en auth.users)
insert into public.admins (user_id) select id from auth.users
where lower(email) in ('docenciatolima@cruzrojacolombiana.org', 'coordinador.convenio9677@cruzrojacolombiana.org', 'tolima@cruzrojacolombiana.org')
on conflict do nothing;

-- ---- Ficha del vehículo
alter table public.dispositivos add column if not exists placa text;
alter table public.dispositivos add column if not exists soat_hasta date;      -- SOAT vigente hasta
alter table public.dispositivos add column if not exists tecno_hasta date;     -- revisión técnico-mecánica vigente hasta
alter table public.dispositivos add column if not exists aceite_fecha date;    -- último cambio de aceite (el siguiente: 3 meses después)

-- ---- Predeberes: una fila por inspección (el conductor la llena al empezar el día, desde el panel Mi vehículo)
create table if not exists public.predeberes (
  id            bigint generated always as identity primary key,
  dispositivo   bigint not null references public.dispositivos(id) on delete cascade,
  dia           date not null default (now() at time zone 'America/Bogota')::date,
  creado        timestamptz not null default now(),
  user_id       uuid references auth.users(id) on delete set null,   -- quien lo llenó, si tenía sesión
  conductor     text not null,
  doctipo       text, docnum text, cel text,
  vehiculo      text, placa text,
  movil         text,                                                -- "20" de "Móvil 20"
  tipo          text,                                                -- Camioneta | Ambulancia | …
  municipio     text,
  km            double precision,                                    -- kilometraje del tablero (GPS) al llenarlo
  respuestas    jsonb not null default '{}',                         -- {"luces":"ok","frenos":"mal",…}: ok = Cumple, mal = No cumple
  malos         int not null default 0,                              -- cuántos puntos quedaron en "No cumple"
  fugas         boolean not null default false,                      -- ¿fugas o fallas mecánicas?
  fugas_desc    text,
  apto          boolean not null default true,                       -- concepto operacional: apto / no apto para operar
  observaciones text                                                 -- novedades identificadas
);
create index if not exists predeberes_dia on public.predeberes(dia, dispositivo);
alter table public.predeberes enable row level security;
-- sin políticas: se escribe con guardar_predeber() (con la clave del QR) y se lee con las funciones de abajo
revoke all on public.predeberes from anon, authenticated;

-- la clave del QR identifica el vehículo (como en la función "ubicacion"); null si no es válida
create or replace function public.vehiculo_por_clave(clave text) returns public.dispositivos
language sql stable security definer set search_path = public, extensions as $$
  select * from public.dispositivos d
  where d.clave_hash = encode(extensions.digest(vehiculo_por_clave.clave, 'sha256'), 'hex') and d.activo and d.tipo <> 'servidor';
$$;
revoke all on function public.vehiculo_por_clave(text) from public, anon, authenticated;

-- km que muestra el tablero para un vehículo (odómetro del rastreador, o la base puesta a mano + GPS, o solo GPS)
create or replace function public.km_vehiculo(id bigint) returns double precision
language sql stable security definer set search_path = public as $$
  select round(public.km_mostrar(k)::numeric, 1)::double precision from public.kilometraje k where k.clave = 'd:' || km_vehiculo.id;
$$;
revoke all on function public.km_vehiculo(bigint) from public, anon, authenticated;

-- avisos de la ficha: vencido o faltan 14 días o menos (SOAT, tecnomecánica, aceite cada 3 meses)
create or replace function public.avisos_vehiculo(d public.dispositivos) returns jsonb
language sql stable set search_path = public as $$
  with hoy as (select (now() at time zone 'America/Bogota')::date as h),
  f as (select 'SOAT' as que, d.soat_hasta as hasta union all
        select 'Tecnomecánica', d.tecno_hasta union all
        select 'Cambio de aceite', (d.aceite_fecha + interval '3 months')::date)
  select coalesce(jsonb_agg(jsonb_build_object('que', f.que, 'hasta', f.hasta, 'dias', f.hasta - hoy.h) order by f.hasta), '[]')
  from f, hoy where f.hasta is not null and f.hasta - hoy.h <= 14;
$$;

-- Panel Mi vehículo (con la clave del QR, con o sin sesión): ficha, km y si ya se hicieron los predeberes hoy
create or replace function public.mi_vehiculo(clave text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d public.dispositivos; p public.predeberes; hoy date := (now() at time zone 'America/Bogota')::date;
begin
  d := public.vehiculo_por_clave(clave);
  if d.id is null then raise exception 'Clave de vehículo no válida o vehículo eliminado'; end if;
  select * into p from public.predeberes where dispositivo = d.id and dia = hoy order by creado desc limit 1;
  return jsonb_build_object('id', d.id, 'nombre', coalesce((select nombre from public.ubicaciones_nombres where ubicaciones_nombres.clave = 'd:' || d.id), d.nombre),
    'clase', d.clase, 'placa', d.placa, 'soat_hasta', d.soat_hasta, 'tecno_hasta', d.tecno_hasta, 'aceite_fecha', d.aceite_fecha,
    'km', public.km_vehiculo(d.id), 'avisos', public.avisos_vehiculo(d),
    'hoy', case when p.id is null then null else jsonb_build_object('hora', p.creado, 'conductor', p.conductor, 'malos', p.malos, 'apto', p.apto) end);
end $$;
revoke all on function public.mi_vehiculo(text) from public;
grant execute on function public.mi_vehiculo(text) to anon, authenticated;

-- Guardar los predeberes (con la clave del QR). Con sesión, el conductor sale de 👤 Mi perfil.
-- Las preguntas son las del "Formato de inspección pre operacional vehicular" (Google Forms) que se usaba antes.
drop function if exists public.guardar_predeber(text, jsonb, text, text, text, text, text);
create or replace function public.guardar_predeber(clave text, respuestas jsonb, observaciones text default null,
  conductor text default null, doctipo text default null, docnum text default null, cel text default null,
  municipio text default null, fugas boolean default false, fugas_desc text default null, apto boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d public.dispositivos; pf record; n int; nom text; v text; dt text := doctipo; dn text := docnum; c text := cel; id bigint;
begin
  d := public.vehiculo_por_clave(clave);
  if d.id is null then raise exception 'Clave de vehículo no válida o vehículo eliminado'; end if;
  if jsonb_typeof(respuestas) <> 'object' or (select count(*) from jsonb_object_keys(respuestas)) > 80 then raise exception 'Respuestas no válidas'; end if;
  nom := nullif(left(trim(conductor), 80), '');
  if auth.uid() is not null then
    select * into pf from public.perfiles where user_id = auth.uid();
    if found then
      nom := coalesce(nullif(trim(pf.nombre), ''), nom); dt := coalesce(nullif(pf.doctipo, ''), dt);
      dn := coalesce(nullif(pf.docnum, ''), dn); c := coalesce(nullif(pf.cel, ''), c);
    end if;
  end if;
  if nom is null then raise exception 'Escriba el nombre del conductor'; end if;
  if coalesce(fugas, false) and nullif(trim(fugas_desc), '') is null then raise exception 'Describa las fugas o fallas mecánicas'; end if;
  select count(*) into n from jsonb_each_text(respuestas) where value = 'mal';
  v := coalesce((select nombre from public.ubicaciones_nombres where ubicaciones_nombres.clave = 'd:' || d.id), d.nombre);
  insert into public.predeberes (dispositivo, user_id, conductor, doctipo, docnum, cel, vehiculo, placa, movil, tipo, municipio, km,
    respuestas, malos, fugas, fugas_desc, apto, observaciones)
  values (d.id, auth.uid(), nom, left(dt, 10), left(dn, 20), left(c, 20), v, d.placa, substring(v from '\d+'),
    case d.clase when 'ambulancia' then 'Ambulancia' when 'camion' then 'Camión' when 'bicicleta' then 'Bicicleta' else 'Camioneta' end,
    nullif(left(trim(municipio), 60), ''), public.km_vehiculo(d.id), respuestas, n, coalesce(fugas, false),
    case when fugas then nullif(left(trim(fugas_desc), 1000), '') end, coalesce(apto, true), nullif(left(trim(observaciones), 1000), ''))
  returning predeberes.id into id;
  return jsonb_build_object('id', id, 'malos', n, 'conductor', nom);
end $$;
revoke all on function public.guardar_predeber(text, jsonb, text, text, text, text, text, text, boolean, text, boolean) from public;
grant execute on function public.guardar_predeber(text, jsonb, text, text, text, text, text, text, boolean, text, boolean) to anon, authenticated;

-- Panel 🚑 Vehículos (con sesión): ficha, km, avisos y los últimos predeberes de cada vehículo
create or replace function public.fichas_vehiculos() returns table (id bigint, placa text, soat_hasta date, tecno_hasta date,
  aceite_fecha date, km double precision, avisos jsonb, predeber_dia date, predeber_malos int)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Inicie sesión'; end if;
  return query select d.id, d.placa, d.soat_hasta, d.tecno_hasta, d.aceite_fecha, public.km_vehiculo(d.id), public.avisos_vehiculo(d),
    p.dia, p.malos
    from public.dispositivos d
    left join lateral (select x.dia, x.malos from public.predeberes x where x.dispositivo = d.id order by x.creado desc limit 1) p on true
    where d.tipo <> 'servidor';
end $$;
revoke all on function public.fichas_vehiculos() from public, anon;
grant execute on function public.fichas_vehiculos() to authenticated;

-- Cambiar la ficha (solo coordinadores = public.admins)
create or replace function public.ficha_vehiculo(id bigint, placa text, soat_hasta date, tecno_hasta date, aceite_fecha date) returns void
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.es_admin() then raise exception 'Solo un coordinador puede cambiar la ficha del vehículo'; end if;
  update public.dispositivos set placa = nullif(upper(regexp_replace(ficha_vehiculo.placa, '\s+', '', 'g')), ''),
    soat_hasta = ficha_vehiculo.soat_hasta, tecno_hasta = ficha_vehiculo.tecno_hasta, aceite_fecha = ficha_vehiculo.aceite_fecha
  where dispositivos.id = ficha_vehiculo.id and tipo <> 'servidor';
  if not found then raise exception 'No existe ese vehículo'; end if;
end $$;
revoke all on function public.ficha_vehiculo(bigint, text, date, date, date) from public, anon;
grant execute on function public.ficha_vehiculo(bigint, text, date, date, date) to authenticated;

-- Predeberes entre dos fechas, para descargar en Excel (solo coordinadores: tiene documentos y celulares)
create or replace function public.predeberes_lista(desde date, hasta date) returns setof public.predeberes
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.es_admin() then raise exception 'Solo un coordinador puede descargar los predeberes'; end if;
  if hasta < desde or hasta - desde > 400 then raise exception 'Elija un rango de fechas de hasta 400 días'; end if;
  return query select * from public.predeberes where dia between desde and hasta order by dia, vehiculo, creado;
end $$;
revoke all on function public.predeberes_lista(date, date) from public, anon;
grant execute on function public.predeberes_lista(date, date) to authenticated;

-- El kilometraje a mano (en lugar del odómetro) ahora es solo para coordinadores
create or replace function public.fijar_odometro(clave text, km double precision) returns void
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare k public.kilometraje;
begin
  if auth.uid() is null then raise exception 'Inicie sesión para cambiar el kilometraje'; end if;
  if not public.es_admin() then raise exception 'Solo un coordinador puede poner el kilometraje'; end if;
  if fijar_odometro.clave not like 'd:%' and fijar_odometro.clave not like 't:%' then
    raise exception 'Solo se puede poner el odómetro de un vehículo'; end if;
  if km is null or km < 0 or km > 5000000 then raise exception 'Kilometraje inválido'; end if;
  insert into public.kilometraje (clave) values (fijar_odometro.clave) on conflict (clave) do nothing;
  update public.kilometraje set base_km = km, base_km_gps = km_gps, base_en = now(), odo_km = null, odo_dia_km = null, actualizado = now()
    where clave = fijar_odometro.clave returning * into k;
  update public.ubicaciones set km_total = round(km_mostrar(k)::numeric, 1) where clave = fijar_odometro.clave;
end $$;
revoke all on function public.fijar_odometro(text, double precision) from public, anon;
grant execute on function public.fijar_odometro(text, double precision) to authenticated;

-- ---- Tipo "Camión" (ícono 🚚): crear_vehiculo y clase_vehiculo lo aceptan (igual que en ubicaciones.sql)
create or replace function public.crear_vehiculo(nombre text, clase text default 'camioneta') returns bigint
language plpgsql security definer set search_path = public, extensions as $$
#variable_conflict use_column
declare k text := encode(extensions.gen_random_bytes(18), 'hex'); n text := left(trim(crear_vehiculo.nombre), 40); i bigint;
begin
  if auth.uid() is null then raise exception 'Inicie sesión'; end if;
  if not public.es_admin() then raise exception 'Solo un administrador puede editar los vehículos'; end if;
  if coalesce(n, '') = '' then raise exception 'Escriba el nombre del vehículo, por ejemplo Móvil 20'; end if;
  if crear_vehiculo.clase not in ('camioneta', 'pickup', 'ambulancia', 'camion', 'bicicleta') then raise exception 'Clase de vehículo no válida'; end if;
  if exists (select 1 from public.dispositivos d left join public.ubicaciones_nombres un on un.clave = 'd:' || d.id
             where d.tipo <> 'servidor' and lower(coalesce(un.nombre, d.nombre)) = lower(n)) then
    raise exception 'Ya existe un vehículo llamado %. Use su Código QR o elija otro nombre.', n;
  end if;
  insert into public.dispositivos (nombre, tipo, clave_hash, clave_qr, clase)
  values (n, 'vehiculo', encode(extensions.digest(k, 'sha256'), 'hex'), k, crear_vehiculo.clase) returning id into i;
  return i;
end $$;
create or replace function public.clase_vehiculo(id bigint, clase text) returns void
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  if auth.uid() is null then raise exception 'Inicie sesión'; end if;
  if not public.es_admin() then raise exception 'Solo un administrador puede editar los vehículos'; end if;
  if clase_vehiculo.clase not in ('camioneta', 'pickup', 'ambulancia', 'camion', 'bicicleta') then raise exception 'Clase de vehículo no válida'; end if;
  update public.dispositivos set clase = clase_vehiculo.clase where dispositivos.id = clase_vehiculo.id;
  update public.ubicaciones set clase = clase_vehiculo.clase where clave = 'd:' || clase_vehiculo.id;
end $$;

-- ---- Móviles 11, 17, 22 y las ambulancias 10, 130 y 135 (del formulario anterior): se crean si no existen, cada uno con su clave para el código QR
do $$
declare v record; k text;
begin
  for v in select * from (values ('Móvil 11', 'camioneta'), ('Móvil 17', 'camioneta'), ('Móvil 22', 'camion'),
      ('Móvil 10', 'ambulancia'), ('Móvil 130', 'ambulancia'), ('Móvil 135', 'ambulancia')) as t(nombre, clase) loop
    if not exists (select 1 from public.dispositivos d left join public.ubicaciones_nombres n on n.clave = 'd:' || d.id
                   where d.tipo <> 'servidor' and lower(coalesce(n.nombre, d.nombre)) = lower(v.nombre)) then
      k := encode(extensions.gen_random_bytes(18), 'hex');
      insert into public.dispositivos (nombre, tipo, clave_hash, clave_qr, clase)
      values (v.nombre, 'vehiculo', encode(extensions.digest(k, 'sha256'), 'hex'), k, v.clase);
    end if;
  end loop;
end $$;

-- ---- Placas y kilometraje de la flota, tomados de las respuestas del formulario anterior (última respuesta de cada móvil,
-- hasta el 4 de diciembre de 2026). Solo se llenan si están vacíos, así que correr esto otra vez no cambia lo que se haya editado.
do $$
declare f record; i bigint;
begin
  for f in select * from (values ('Móvil 20', 'HTY684', 201555), ('Móvil 42', 'DXK501', 222347), ('Móvil 45', 'GLW802', 68420),
      ('Móvil 11', 'MWQ506', 166162), ('Móvil 17', 'ICN417', 237876), ('Móvil 22', 'BIR122', 204259),
      ('Móvil 10', 'ICL145', 77043), ('Móvil 130', 'RCZ598', 58963), ('Móvil 135', 'RDW087', 92024)) as t(nombre, placa, km) loop
    select d.id into i from public.dispositivos d left join public.ubicaciones_nombres n on n.clave = 'd:' || d.id
      where d.tipo <> 'servidor' and lower(coalesce(n.nombre, d.nombre)) = lower(f.nombre) order by d.activo desc, d.id limit 1;
    continue when i is null;
    update public.dispositivos set placa = f.placa where id = i and placa is null;
    insert into public.kilometraje (clave) values ('d:' || i) on conflict (clave) do nothing;
    update public.kilometraje set base_km = f.km, base_km_gps = km_gps, base_en = now(), odo_km = null, odo_dia_km = null, actualizado = now()
      where clave = 'd:' || i and base_km is null;
  end loop;
end $$;
