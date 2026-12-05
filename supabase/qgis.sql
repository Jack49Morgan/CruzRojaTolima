-- SAT Tolima: administrar los datos desde QGIS (conexión directa a PostgreSQL/PostGIS de Supabase).
-- Pegue todo este archivo en Supabase > SQL Editor > New query y pulse "Run". Se puede correr más de una vez.
-- Guía paso a paso: supabase/QGIS.md
--
-- Qué hace:
--   1. Crea el usuario "qgis" (sin contraseña: usted la pone aparte, ver el final). NO es el usuario postgres:
--      solo ve y cambia las capas del esquema "qgis" y las capas propias del esquema "capas".
--   2. Crea el esquema "qgis" con una vista (capa) por cada tabla del SAT que tiene lugar en el mapa.
--      Las tablas que guardan latitud/longitud como números aparecen en QGIS como puntos; al mover un
--      punto o cambiar un dato, el cambio vuelve a la tabla original y el SAT lo muestra en vivo.
--   3. Crea el esquema "capas" para capas nuevas hechas en QGIS (albergues, puntos de encuentro…).
--
-- Seguridad: las vistas corren con los permisos de quien corre este archivo (postgres), así que el usuario
-- qgis NO pasa por las reglas de acceso (RLS) de la página: ve TODO lo de cada capa, también los eventos de
-- práctica y los vigías. Por eso la contraseña de qgis es solo para administradores. El esquema "qgis" NO
-- debe agregarse a "Exposed schemas" de la Data API: así la página pública no puede leerlo.
--
-- Requiere que ya se hayan corrido schema.sql (Eventos). Las capas de vigías, vehículos, operativos y
-- Análisis se crean solo si sus tablas existen (vigias.sql, ubicaciones.sql, operativos-campo.sql,
-- analisis.sql); si corre alguno de esos después, vuelva a correr este archivo.

create extension if not exists postgis with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- 1. Usuario qgis -----------------------------------------------------------------------------------------
do $$ begin
  if not exists (select from pg_roles where rolname = 'qgis') then
    create role qgis login noinherit;          -- sin contraseña: no puede entrar hasta que usted le ponga una
  end if;
end $$;
alter role qgis set search_path = qgis, capas, extensions, public;
alter role qgis set statement_timeout = '120s';
alter role qgis connection limit 10;

create schema if not exists qgis;
create schema if not exists capas;
revoke all on schema qgis, capas from public, anon, authenticated;
grant usage on schema qgis to qgis;
grant usage, create on schema capas to qgis;    -- puede crear y borrar SUS propias capas aquí
grant usage on schema extensions to qgis;       -- tipos y funciones de PostGIS

-- las vistas se vuelven a crear cada vez (así un cambio de columnas no falla); las tablas de la página no se tocan
do $$ declare v text; begin
  for v in select format('%I.%I', schemaname, viewname) from pg_views where schemaname = 'qgis' loop
    execute 'drop view if exists ' || v || ' cascade';
  end loop;
end $$;

-- Ayudas -----------------------------------------------------------------------------------------------------
-- GeoJSON a geometría sin romper toda la capa si un evento tiene un archivo raro
create or replace function qgis.geojson_seguro(g jsonb) returns extensions.geometry
language plpgsql immutable set search_path = extensions, public as $$
begin
  if g is null or jsonb_typeof(g) <> 'object' then return null; end if;
  return ST_SetSRID(ST_Force2D(ST_GeomFromGeoJSON(g::text)), 4326);
exception when others then return null;
end $$;

-- un punto cualquiera (venga en el SRID que venga) a WGS84
create or replace function qgis.a_4326(g extensions.geometry) returns extensions.geometry
language sql immutable set search_path = extensions, public as $$
  select case when g is null then null
              when ST_SRID(g) in (0, 4326) then ST_SetSRID(g, 4326)
              else ST_Transform(g, 4326) end
$$;

create or replace function qgis.entero(t text) returns int language sql immutable as $$
  select case when t ~ '^\s*-?\d+(\.\d+)?\s*$' then round(t::numeric)::int end
$$;

-- 2. Eventos (tabla incidentes: el punto va dentro de datos.punto = [lat, lon]) ----------------------------
create or replace view qgis.eventos as
select i.id,
       i.datos->>'titulo'      as titulo,
       i.datos->>'tipo'        as tipo,          -- inundacion, avenida, deslizamiento, vendaval, incendio, incendio_estructural,
                                                 -- colapso, volcan, sismo, accidente, desaparecido, conflicto, otro
       i.estado                as estado,        -- activo, controlado, cerrado
       coalesce(i.fecha, i.datos->>'fecha') as fecha,   -- hora Colombia, AAAA-MM-DDTHH:MM
       i.datos->>'municipio'   as municipio,
       i.datos->>'lugar'       as lugar,
       i.datos->>'descripcion' as descripcion,
       i.datos->>'acciones'    as acciones,
       coalesce((i.datos->>'practica')::boolean, false) as practica,
       qgis.entero(i.afectados->>'fallecidos') as fallecidos,
       qgis.entero(i.afectados->>'heridos')    as heridos,
       qgis.entero(i.afectados->>'personas')   as personas,
       qgis.entero(i.afectados->>'viviendas')  as viviendas,
       i.autor, i.creado, i.actualizado,
       (case when jsonb_typeof(i.datos->'punto') = 'array' and jsonb_array_length(i.datos->'punto') >= 2
             then extensions.ST_SetSRID(extensions.ST_MakePoint((i.datos->'punto'->>1)::float8, (i.datos->'punto'->>0)::float8), 4326)
        end)::extensions.geometry(Point, 4326) as geom
from public.incidentes i;

create or replace function qgis.eventos_escribir() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare d jsonb; p jsonb; g geometry;
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from public.medios where incidente_id = old.id) then
      raise exception 'El evento "%" tiene fotos o videos: bórrelo desde la página del SAT para que se borren también los archivos.', old.titulo;
    end if;
    delete from public.incidentes where id = old.id;
    return old;
  end if;

  if new.tipo is not null and new.tipo not in ('inundacion','avenida','deslizamiento','vendaval','incendio','incendio_estructural',
      'colapso','volcan','sismo','accidente','desaparecido','conflicto','otro') then
    raise exception 'Tipo "%" no válido. Use: inundacion, avenida, deslizamiento, vendaval, incendio, incendio_estructural, colapso, volcan, sismo, accidente, desaparecido, conflicto u otro.', new.tipo;
  end if;
  if new.estado is not null and new.estado not in ('activo','controlado','cerrado','atencion') then
    raise exception 'Estado "%" no válido. Use: activo, controlado o cerrado.', new.estado;
  end if;
  if new.fecha is not null and new.fecha !~ '^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$' then
    raise exception 'Fecha "%" no válida. Escriba AAAA-MM-DDTHH:MM, por ejemplo 2026-12-05T14:30 (hora Colombia).', new.fecha;
  end if;

  g := qgis.a_4326(new.geom);
  p := case when g is null then 'null'::jsonb
            else jsonb_build_array(round(ST_Y(g)::numeric, 6), round(ST_X(g)::numeric, 6)) end;

  if tg_op = 'INSERT' then
    new.id := coalesce(nullif(new.id, ''), 'q' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
    new.fecha := coalesce(new.fecha, to_char(now() at time zone 'America/Bogota', 'YYYY-MM-DD"T"HH24:MI'));
    d := jsonb_build_object('tipo', coalesce(new.tipo, 'otro'), 'titulo', coalesce(new.titulo, ''), 'fecha', new.fecha,
           'municipio', coalesce(new.municipio, ''), 'lugar', coalesce(new.lugar, ''), 'descripcion', coalesce(new.descripcion, ''),
           'acciones', coalesce(new.acciones, ''), 'practica', coalesce(new.practica, false), 'punto', p,
           'via', 0, 'puente', 0, 'ha', 0, 'registra', 'QGIS');
    insert into public.incidentes (id, datos, estado, afectados, fecha, autor)
    values (new.id, d, coalesce(new.estado, 'activo'),
            jsonb_build_object('fallecidos', new.fallecidos, 'heridos', new.heridos, 'personas', new.personas, 'viviendas', new.viviendas),
            new.fecha, 'QGIS');
    return new;
  end if;

  -- UPDATE: solo se cambian los campos de la capa; lo demás del evento (fotos, personal, área…) queda igual
  if new.id is distinct from old.id then raise exception 'No se puede cambiar el id de un evento.'; end if;
  update public.incidentes i set
    datos = i.datos || jsonb_build_object('tipo', coalesce(new.tipo, i.datos->>'tipo', 'otro'), 'titulo', coalesce(new.titulo, ''),
              'fecha', new.fecha, 'municipio', coalesce(new.municipio, ''), 'lugar', coalesce(new.lugar, ''),
              'descripcion', coalesce(new.descripcion, ''), 'acciones', coalesce(new.acciones, ''),
              'practica', coalesce(new.practica, false), 'punto', p),
    estado = coalesce(new.estado, i.estado),
    fecha = new.fecha,
    afectados = coalesce(i.afectados, '{}'::jsonb) || jsonb_build_object('fallecidos', new.fallecidos, 'heridos', new.heridos,
                  'personas', new.personas, 'viviendas', new.viviendas),
    actualizado = now()
  where i.id = old.id;
  return new;
end $$;

drop trigger if exists escribir on qgis.eventos;
create trigger escribir instead of insert or update or delete on qgis.eventos
  for each row execute function qgis.eventos_escribir();

-- Áreas de los eventos (datos.geo, polígonos dibujados o subidos en KML/GeoJSON)
create or replace view qgis.eventos_areas as
select * from (
  select i.id,
         i.datos->>'titulo'  as titulo,
         i.datos->>'geoName' as area_nombre,
         (select extensions.ST_Multi(extensions.ST_CollectionExtract(extensions.ST_Collect(qgis.geojson_seguro(f->'geometry')), 3))
            from jsonb_array_elements(i.datos->'geo'->'features') f
         )::extensions.geometry(MultiPolygon, 4326) as geom
  from public.incidentes i
  where jsonb_typeof(i.datos->'geo'->'features') = 'array'
) a
where a.geom is not null and not extensions.ST_IsEmpty(a.geom);   -- solo los eventos que tienen polígonos

create or replace function qgis.eventos_areas_escribir() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare otros jsonb; g geometry; nombre text;
begin
  if tg_op = 'INSERT' and not exists (select 1 from public.incidentes where id = new.id) then
    raise exception 'Escriba en "id" el id de un evento que ya exista (cópielo de la capa eventos).';
  end if;
  if tg_op = 'UPDATE' and new.id is distinct from old.id then raise exception 'No se puede cambiar el id.'; end if;

  if tg_op = 'DELETE' then   -- quita solo los polígonos; líneas y puntos subidos con el área se conservan
    update public.incidentes i set
      datos = case when jsonb_array_length(x.otros) = 0 then (i.datos - 'geo' - 'geoName')
                   else jsonb_set(i.datos, '{geo,features}', x.otros) end,
      actualizado = now()
    from (select coalesce(jsonb_agg(f) filter (where coalesce(f->'geometry'->>'type', '') not in ('Polygon', 'MultiPolygon')), '[]') as otros
            from public.incidentes j, jsonb_array_elements(coalesce(j.datos->'geo'->'features', '[]')) f where j.id = old.id) x
    where i.id = old.id;
    return old;
  end if;

  g := ST_Multi(ST_CollectionExtract(ST_MakeValid(qgis.a_4326(new.geom)), 3));
  select coalesce(jsonb_agg(f) filter (where coalesce(f->'geometry'->>'type', '') not in ('Polygon', 'MultiPolygon')), '[]')
    into otros
    from public.incidentes j, jsonb_array_elements(case when jsonb_typeof(j.datos->'geo'->'features') = 'array' then j.datos->'geo'->'features' else '[]' end) f
   where j.id = new.id;
  nombre := coalesce(nullif(new.area_nombre, ''), 'Área dibujada en QGIS');
  update public.incidentes i set
    datos = i.datos || jsonb_build_object('geoName', nombre, 'geo', jsonb_build_object('type', 'FeatureCollection', 'features',
              coalesce(otros, '[]'::jsonb) || case when g is null or ST_IsEmpty(g) then '[]'::jsonb
                else jsonb_build_array(jsonb_build_object('type', 'Feature', 'properties', jsonb_build_object('nombre', nombre),
                       'geometry', ST_AsGeoJSON(g, 6)::jsonb)) end)),
    actualizado = now()
  where i.id = new.id;
  return new;
end $$;

drop trigger if exists escribir on qgis.eventos_areas;
create trigger escribir instead of insert or update or delete on qgis.eventos_areas
  for each row execute function qgis.eventos_areas_escribir();

grant select, insert, update, delete on qgis.eventos, qgis.eventos_areas to qgis;

-- 3. Capas que dependen de tablas opcionales -----------------------------------------------------------------
-- Vigías comunitarios (lat/lon como números)
do $do$ begin
if to_regclass('public.vigias') is not null then
  execute $v$
  create or replace view qgis.vigias as
  select v.id, v.indicativo, v.nombre, v.municipio, v.vereda, v.canal, v.telefono, v.pluviometro, v.activo, v.nota, v.ejemplo, v.creado,
         extensions.ST_SetSRID(extensions.ST_MakePoint(v.lon, v.lat), 4326)::extensions.geometry(Point, 4326) as geom
  from public.vigias v $v$;

  execute $v$
  create or replace function qgis.vigias_escribir() returns trigger
  language plpgsql security definer set search_path = public, extensions as $f$
  declare g geometry;
  begin
    if tg_op = 'DELETE' then delete from public.vigias where id = old.id; return old; end if;
    g := qgis.a_4326(new.geom);
    if g is null then raise exception 'Cada vigía necesita un punto en el mapa.'; end if;
    if tg_op = 'INSERT' then
      insert into public.vigias (indicativo, nombre, municipio, vereda, lat, lon, canal, telefono, pluviometro, activo, nota, ejemplo)
      values (coalesce(new.indicativo, 'Vigía ' || coalesce(new.vereda, '')), coalesce(new.nombre, ''), coalesce(new.municipio, ''),
              coalesce(new.vereda, ''), round(ST_Y(g)::numeric, 6), round(ST_X(g)::numeric, 6), new.canal, new.telefono,
              coalesce(new.pluviometro, false), coalesce(new.activo, true), new.nota, coalesce(new.ejemplo, false))
      returning id into new.id;
      return new;
    end if;
    update public.vigias set indicativo = new.indicativo, nombre = new.nombre, municipio = new.municipio, vereda = new.vereda,
      lat = round(ST_Y(g)::numeric, 6), lon = round(ST_X(g)::numeric, 6), canal = new.canal, telefono = new.telefono,
      pluviometro = coalesce(new.pluviometro, false), activo = coalesce(new.activo, true), nota = new.nota, ejemplo = coalesce(new.ejemplo, false)
    where id = old.id;
    return new;
  end $f$ $v$;

  execute 'drop trigger if exists escribir on qgis.vigias';
  execute 'create trigger escribir instead of insert or update or delete on qgis.vigias for each row execute function qgis.vigias_escribir()';
  execute 'grant select, insert, update, delete on qgis.vigias to qgis';
end if;
end $do$;

-- Vehículos y personas en vivo + recorridos (solo lectura: las posiciones las mandan los GPS)
do $do$ begin
if to_regclass('public.ubicaciones') is not null then
  execute $v$
  create or replace view qgis.ubicaciones_en_vivo as
  select u.clave, u.tipo, coalesce(n.nombre, u.nombre) as nombre, u.clase, u.estado, u.precision_m, u.velocidad, u.rumbo, u.bateria,
         u.fuente, u.creado as hora,
         extensions.ST_SetSRID(extensions.ST_MakePoint(u.lon, u.lat), 4326)::extensions.geometry(Point, 4326) as geom
  from public.ubicaciones u
  left join public.ubicaciones_nombres n on n.clave = u.clave $v$;

  -- una línea por vehículo o persona y por día (hora Colombia)
  execute $v$
  create or replace view qgis.recorridos as
  select r.clave || ' ' || r.dia as fid, r.clave, coalesce(n.nombre, u.nombre, r.clave) as nombre, r.dia,
         r.puntos, r.desde, r.hasta,
         round((extensions.ST_Length(r.geom::extensions.geography) / 1000)::numeric, 2) as km,
         r.geom::extensions.geometry(LineString, 4326) as geom
  from (select clave, (creado at time zone 'America/Bogota')::date as dia, count(*) as puntos, min(creado) as desde, max(creado) as hasta,
               extensions.ST_MakeLine(extensions.ST_SetSRID(extensions.ST_MakePoint(lon, lat), 4326) order by creado) as geom
          from public.ubicaciones_recorrido group by 1, 2 having count(*) > 1) r
  left join public.ubicaciones u on u.clave = r.clave
  left join public.ubicaciones_nombres n on n.clave = r.clave $v$;

  execute 'grant select on qgis.ubicaciones_en_vivo, qgis.recorridos to qgis';
end if;
end $do$;

-- Planificación de operativo: aportes de campo (fotos, daños, waypoints) y recorridos del equipo
do $do$ begin
if to_regclass('public.operativo_aportes') is not null then
  execute $v$
  create or replace view qgis.operativo_aportes as
  select a.id, a.operativo_id, o.titulo as operativo, a.tipo, a.nota, a.autor, a.foto, a.precision_m, a.creado, a.actualizado,
         extensions.ST_SetSRID(extensions.ST_MakePoint(a.lon, a.lat), 4326)::extensions.geometry(Point, 4326) as geom
  from public.operativo_aportes a
  join public.operativos o on o.id = a.operativo_id $v$;

  execute $v$
  create or replace function qgis.operativo_aportes_escribir() returns trigger
  language plpgsql security definer set search_path = public, extensions as $f$
  declare g geometry;
  begin
    if tg_op = 'DELETE' then
      if old.foto is not null then raise exception 'Este aporte tiene foto: bórrelo desde la Planificación de operativo.'; end if;
      delete from public.operativo_aportes where id = old.id; return old;
    end if;
    g := qgis.a_4326(new.geom);
    if g is null then raise exception 'Cada aporte necesita un punto en el mapa.'; end if;
    if tg_op = 'INSERT' then
      if not exists (select 1 from public.operativos where id = new.operativo_id) then
        raise exception 'Escriba en "operativo_id" el id de un operativo que ya exista.';
      end if;
      insert into public.operativo_aportes (operativo_id, tipo, lat, lon, nota, autor, dispositivo)
      values (new.operativo_id, coalesce(new.tipo, 'waypoint'), round(ST_Y(g)::numeric, 6), round(ST_X(g)::numeric, 6),
              new.nota, coalesce(new.autor, 'QGIS'), 'qgis-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
      returning id into new.id;
      return new;
    end if;
    update public.operativo_aportes set tipo = new.tipo, nota = new.nota, autor = new.autor,
      lat = round(ST_Y(g)::numeric, 6), lon = round(ST_X(g)::numeric, 6), actualizado = now()
    where id = old.id;
    return new;
  end $f$ $v$;

  execute 'drop trigger if exists escribir on qgis.operativo_aportes';
  execute 'create trigger escribir instead of insert or update or delete on qgis.operativo_aportes for each row execute function qgis.operativo_aportes_escribir()';
  execute 'grant select, insert, update, delete on qgis.operativo_aportes to qgis';
end if;
if to_regclass('public.operativo_trazas') is not null then
  execute $v$
  create or replace view qgis.operativo_recorridos as
  select t.persona as id, t.operativo_id, o.titulo as operativo, a.autor as persona, count(*) as puntos,
         min(t.momento) as desde, max(t.momento) as hasta,
         extensions.ST_MakeLine(extensions.ST_SetSRID(extensions.ST_MakePoint(t.lon, t.lat), 4326) order by t.momento)::extensions.geometry(LineString, 4326) as geom
  from public.operativo_trazas t
  join public.operativos o on o.id = t.operativo_id
  left join public.operativo_aportes a on a.id = t.persona
  group by t.persona, t.operativo_id, o.titulo, a.autor
  having count(*) > 1 $v$;
  execute 'grant select on qgis.operativo_recorridos to qgis';
end if;
end $do$;

-- Análisis espacial: estas tablas ya tienen geometría. Vistas simples (se editan sin más).
-- Ojo: la Action "Cargar datos de análisis" las vuelve a llenar; lo que cambie a mano se pierde al recargar.
do $do$ begin
if to_regclass('public.an_lugares') is not null then
  execute 'create or replace view qgis.analisis_lugares as select id, cat, nombre, tipo, geom from public.an_lugares';
  execute 'create or replace view qgis.analisis_unidades as select id, tipo, nombre, municipio, pob, geom from public.an_unidades';
  execute 'create or replace view qgis.analisis_edificios as select id, area_m2, pob, mun, vereda, geom from public.an_edificios';
  execute 'grant select, insert, update, delete on qgis.analisis_lugares, qgis.analisis_unidades to qgis';
  execute 'grant select on qgis.analisis_edificios to qgis';
end if;
end $do$;

-- 4. Comentarios: QGIS los muestra al pasar el mouse por la capa en el Navegador --------------------------
comment on schema qgis  is 'SAT Tolima: capas para QGIS (vistas sobre las tablas de la página)';
comment on schema capas is 'SAT Tolima: capas propias creadas desde QGIS';
comment on view qgis.eventos       is 'Eventos del SAT. tipo: inundacion, avenida, deslizamiento, vendaval, incendio, incendio_estructural, colapso, volcan, sismo, accidente, desaparecido, conflicto, otro. estado: activo, controlado, cerrado.';
comment on view qgis.eventos_areas is 'Área (polígonos) de cada evento. Para agregar un área a un evento sin área: dibuje el polígono y escriba el id del evento.';

-- 5. Contraseña (córrala APARTE, una vez, cambiando el texto; luego borre esa consulta del SQL Editor):
--      alter role qgis with password 'una-clave-larga-y-unica';
-- Para quitar el acceso de QGIS en cualquier momento:
--      alter role qgis nologin;
-- Para borrarlo todo (las tablas de la página no se tocan):
--      drop schema qgis cascade;   -- y si no quiere sus capas propias: drop schema capas cascade;
--      drop owned by qgis; drop role qgis;
