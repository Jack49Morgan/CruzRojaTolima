-- SAT Tolima: página 🔑 Permisos (permisos.html). SOLO Jack la puede abrir.
-- Desde allí se cambian los permisos de las cuentas (Administrador, Calendario, Mapas, Vehículos, Historial de alertas,
-- Análisis, Vigías, Convocatorias, las páginas en prueba, Permisos, bloquear la cuenta) y la lista de voluntarios (activo, roles, cuenta vinculada).
-- Volver a correrlo NO quita ni devuelve permisos ya cambiados: cada lista nueva se llena una sola vez, la primera vez.
-- Requiere ubicaciones.sql (public.admins), analisis.sql (public.analistas), vigias.sql (public.vigias_acceso)
-- y calendario-personas.sql (public.personas). Si alguno no se ha corrido, esta página lo dice y sigue con lo demás.
-- Pegue todo este archivo en Supabase > SQL Editor > New query y pulse "Run". Se puede correr más de una vez.

-- 0. Quién puede abrir la página: el administrador del tablero que no es la cuenta de docencia (igual que Análisis y Vigías).
create table if not exists public.permisos_admin (
  user_id uuid primary key references auth.users(id) on delete cascade,
  creado  timestamptz not null default now()
);
alter table public.permisos_admin enable row level security;
revoke all on public.permisos_admin from anon, authenticated;
insert into public.permisos_admin (user_id)
  select a.user_id from public.admins a join auth.users u on u.id = a.user_id
  where u.email not ilike 'docenciatolima@%'
on conflict do nothing;
-- Agregar a otra persona más adelante (con el correo con que inicia sesión en el tablero):
--   insert into public.permisos_admin (user_id) select id from auth.users where email = 'correo@ejemplo.com' on conflict do nothing;

create or replace function public.puede_permisos() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.permisos_admin where user_id = auth.uid());
$$;
revoke all on function public.puede_permisos() from public, anon;
grant execute on function public.puede_permisos() to authenticated;

-- 0b. Calendario: quién puede crear, editar y borrar actividades vuelve a ser una lista (public.calendario_editores).
-- La primera vez que se corre esto (cuando todavía "cualquier cuenta puede"), se agregan TODAS las cuentas que existen hoy,
-- así nadie pierde el permiso de golpe; después se quita o se da desde la página 🔑 Permisos. Las cuentas nuevas no lo tienen.
create table if not exists public.calendario_editores (
  user_id uuid primary key references auth.users(id) on delete cascade,
  creado  timestamptz not null default now()
);
alter table public.calendario_editores enable row level security;
revoke all on public.calendario_editores from anon, authenticated;
do $$ begin
  if to_regprocedure('public.puede_calendario()') is null
     or pg_get_functiondef('public.puede_calendario()'::regprocedure) ilike '%auth.uid() is not null%' then
    insert into public.calendario_editores (user_id) select id from auth.users where deleted_at is null on conflict do nothing;
  end if;
end $$;
create or replace function public.puede_calendario() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.calendario_editores where user_id = auth.uid());
$$;
revoke all on function public.puede_calendario() from public, anon;
grant execute on function public.puede_calendario() to authenticated;

-- 0c. Mapas (🗺️ Mapa para compartir + 📁 Mapas guardados), Vehículos (🚑 Vehículos) e Historial de alertas (🕘):
-- una lista por página en public.acceso_paginas. La PRIMERA vez que se corre se llena con quienes ya entraban
-- (Mapas y Vehículos: todas las cuentas de hoy; Historial: los administradores), así nadie pierde nada de golpe.
-- public.acceso_paginas_llenas recuerda qué listas ya se llenaron: al volver a correr este archivo no se tocan.
-- Las cuentas nuevas no tienen estos permisos: se dan desde 🔑 Permisos. Los enlaces de mapas ya enviados siguen abriendo para todos.
create table if not exists public.acceso_paginas (
  user_id uuid not null references auth.users(id) on delete cascade,
  pagina  text not null,
  creado  timestamptz not null default now(),
  primary key (user_id, pagina)
);
alter table public.acceso_paginas enable row level security;
revoke all on public.acceso_paginas from anon, authenticated;
create table if not exists public.acceso_paginas_llenas (
  pagina text primary key,
  creado timestamptz not null default now()
);
alter table public.acceso_paginas_llenas enable row level security;
revoke all on public.acceso_paginas_llenas from anon, authenticated;
do $$ begin
  if not exists (select 1 from public.acceso_paginas_llenas where pagina = 'mapas') then
    insert into public.acceso_paginas (user_id, pagina) select id, 'mapas' from auth.users where deleted_at is null on conflict do nothing;
    insert into public.acceso_paginas_llenas (pagina) values ('mapas');
  end if;
  if not exists (select 1 from public.acceso_paginas_llenas where pagina = 'vehiculos') then
    insert into public.acceso_paginas (user_id, pagina) select id, 'vehiculos' from auth.users where deleted_at is null on conflict do nothing;
    insert into public.acceso_paginas_llenas (pagina) values ('vehiculos');
  end if;
  if not exists (select 1 from public.acceso_paginas_llenas where pagina = 'historial') then
    insert into public.acceso_paginas (user_id, pagina) select user_id, 'historial' from public.admins on conflict do nothing;
    insert into public.acceso_paginas_llenas (pagina) values ('historial');
  end if;
  -- 🧭 Planificación y 🔥 Incendios tienen su propio interruptor desde el 02-01-2027; antes venían con Administrador
  if not exists (select 1 from public.acceso_paginas_llenas where pagina = 'planificacion') then
    insert into public.acceso_paginas (user_id, pagina) select a.user_id, x from public.admins a, unnest(array['planificacion', 'incendios']) x on conflict do nothing;
    insert into public.acceso_paginas_llenas (pagina) values ('planificacion');
  end if;
end $$;

-- Páginas y capas EN PRUEBA (24-12-2026): simulacion, aguas, nino, machin, sismos, ubicar, pronosticos, calor, vivo, ortofotos;
-- desde el 25-12-2026 también lluvia (Visor de lluvia 3D) y desde el 27-12-2026 datos (Visualización de datos) y situacion (Situación Colombia / América Latina);
-- desde el 02-01-2027 taller (Cómo se hacen las gráficas, antes incluida en datos) y empleo (pestaña Empleo de Convocatorias, antes incluida en convocatorias) y sitreps (reportes de situación).
-- No se llena ninguna lista: las ve solo el administrador principal (public.permisos_admin) hasta que se le den a una cuenta.

-- La lista está SOLO aquí: la usa permisos_cambiar, y permisos.html la lee para avisar si falta volver a ejecutar este archivo.
create or replace function public.permisos_en_prueba() returns text[]
language sql immutable set search_path = public as $$
  select array['simulacion', 'aguas', 'nino', 'machin', 'sismos', 'ubicar', 'pronosticos', 'calor', 'vivo', 'ortofotos',
               'lluvia', 'situacion', 'datos', 'taller', 'empleo', 'sitreps'];
$$;
revoke all on function public.permisos_en_prueba() from public, anon;
grant execute on function public.permisos_en_prueba() to authenticated;

-- Permisos ABIERTOS (02-01-2027): los tienen todas las cuentas, también las nuevas, hasta que se quiten en 🔑 Permisos.
-- Por eso se guarda solo lo que se quita, con un guion delante (pagina = '-emergencias').
--   emergencias: registrar, actualizar y eliminar emergencias, con sus fotos privadas y modelos 3D. Sin él: lo mismo que ve el público.
--   alertas: 📣 Enviar alerta (y SMS).   reportar: 📍 Reportar con la cuenta.   internas: reuniones, salidas y actividades internas del calendario.
create or replace function public.permisos_abiertos() returns text[]
language sql immutable set search_path = public as $$ select array['emergencias', 'alertas', 'reportar', 'internas']; $$;
-- Lo que se le puede dar a un voluntario que entra con su NÚMERO (sin cuenta): solo páginas sin datos privados del equipo.
-- El número es fácil de copiar del carné: lo privado (Sitreps, Planificación, Vehículos…) exige cuenta con correo y contraseña.
create or replace function public.permisos_voluntario_lista() returns text[]
language sql immutable set search_path = public as $$
  select array_remove(array_remove(public.permisos_en_prueba(), 'sitreps'), 'empleo') || array['reportar'];
$$;
revoke all on function public.permisos_abiertos(), public.permisos_voluntario_lista() from public, anon;
grant execute on function public.permisos_abiertos(), public.permisos_voluntario_lista() to authenticated;

create or replace function public.puede_pagina(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when p = any (public.permisos_abiertos())
    then auth.uid() is not null and not exists (select 1 from public.acceso_paginas where user_id = auth.uid() and pagina = '-' || p)
    else exists (select 1 from public.acceso_paginas where user_id = auth.uid() and pagina = p) end;
$$;
revoke all on function public.puede_pagina(text) from public, anon;
grant execute on function public.puede_pagina(text) to authenticated;

-- 0d. La base de datos también lo exige (no solo los botones):
-- Mapas: leer, guardar, editar y borrar el archivo de mapas y sus miniaturas (archivo-mapas.sql).
do $$ begin
  if to_regclass('public.mapas') is not null then
    drop policy if exists "equipo ve" on public.mapas;
    drop policy if exists "equipo guarda" on public.mapas;
    drop policy if exists "autor o admin edita" on public.mapas;
    drop policy if exists "autor o admin borra" on public.mapas;
    create policy "equipo ve" on public.mapas for select to authenticated using (public.puede_pagina('mapas'));
    create policy "equipo guarda" on public.mapas for insert to authenticated with check (creado_por = auth.uid() and public.puede_pagina('mapas'));
    create policy "autor o admin edita" on public.mapas for update to authenticated
      using (public.puede_pagina('mapas') and (creado_por = auth.uid() or public.es_admin())) with check (true);
    create policy "autor o admin borra" on public.mapas for delete to authenticated
      using (public.puede_pagina('mapas') and (creado_por = auth.uid() or public.es_admin()));
    drop policy if exists "equipo miniaturas" on storage.objects;
    create policy "equipo miniaturas" on storage.objects for all to authenticated
      using (bucket_id = 'mapas' and public.puede_pagina('mapas')) with check (bucket_id = 'mapas' and public.puede_pagina('mapas'));
  end if;
end $$;
-- Historial de alertas: leer las alertas enviadas (y los SMS, si se corrió sms.sql). Antes: solo administradores.
do $$ begin
  if to_regclass('public.alertas_enviadas') is not null then
    drop policy if exists "equipo lee alertas enviadas" on public.alertas_enviadas;
    drop policy if exists "admins leen alertas enviadas" on public.alertas_enviadas;
    create policy "admins leen alertas enviadas" on public.alertas_enviadas for select to authenticated using (public.puede_pagina('historial'));
  end if;
  if to_regclass('public.sms_envios') is not null then
    drop policy if exists "equipo lee envios sms" on public.sms_envios;
    drop policy if exists "admins leen envios sms" on public.sms_envios;
    create policy "admins leen envios sms" on public.sms_envios for select to authenticated using (public.puede_pagina('historial'));
  end if;
end $$;
-- Vehículos: la clave del código QR de cada vehículo (con ella un celular reporta como ese vehículo). Igual que en ubicaciones.sql.
do $$ begin
  if to_regclass('public.dispositivos') is not null then
    execute $f$
create or replace function public.vehiculo_qr(id bigint, nueva boolean default false) returns text
language plpgsql security definer set search_path = public, extensions as $b$
#variable_conflict use_column
declare d public.dispositivos; k text; ok boolean;
begin
  if auth.uid() is null then raise exception 'Inicie sesión'; end if;
  if to_regprocedure('public.puede_pagina(text)') is not null then
    execute 'select public.puede_pagina($1)' into ok using 'vehiculos';
    if not ok then raise exception 'Su cuenta no tiene acceso a 🚑 Vehículos (se da en 🔑 Permisos)'; end if;
  end if;
  select * into d from public.dispositivos where dispositivos.id = vehiculo_qr.id and tipo <> 'servidor';
  if d.id is null then raise exception 'No existe ese vehículo'; end if;
  if d.clave_qr is not null and not nueva then return d.clave_qr; end if;
  if not nueva then return null; end if;
  if not public.es_admin() then raise exception 'Solo un administrador puede darle una clave nueva'; end if;
  k := encode(extensions.gen_random_bytes(18), 'hex');
  update public.dispositivos set clave_hash = encode(extensions.digest(k, 'sha256'), 'hex'), clave_qr = k
    where dispositivos.id = d.id;
  return k;
end $b$ $f$;
    revoke all on function public.vehiculo_qr(bigint, boolean) from public, anon;
    grant execute on function public.vehiculo_qr(bigint, boolean) to authenticated;
  end if;
end $$;

-- Kilometraje de los vehículos (informe de 🚑 Vehículos)
do $$ begin
  if to_regclass('public.km_diario') is not null then
    drop policy if exists "equipo lee" on public.km_diario;
    create policy "equipo lee" on public.km_diario for select to authenticated using ((select public.puede_pagina('vehiculos')));
    drop policy if exists "equipo lee" on public.kilometraje;
    create policy "equipo lee" on public.kilometraje for select to authenticated using ((select public.puede_pagina('vehiculos')));
    execute $f$
create or replace function public.km_por_dia(desde date, hasta date)
returns table (clave text, nombre text, dia date, km double precision)
language plpgsql security definer set search_path = public as $b$
begin
  if auth.uid() is null then raise exception 'Inicie sesión'; end if;
  if not public.puede_pagina('vehiculos') then raise exception 'Su cuenta no tiene acceso a 🚑 Vehículos (se da en 🔑 Permisos)'; end if;
  if hasta < desde or hasta - desde > 400 then raise exception 'Elija un rango de fechas de hasta 400 días'; end if;
  return query
    select k.clave, coalesce(n.nombre, d.nombre, (select kd.nombre from public.km_diario kd where kd.clave = k.clave and kd.nombre is not null order by kd.dia desc limit 1), k.clave),
      k.dia, round(k.km::numeric, 1)::double precision
    from public.km_diario k
    left join public.ubicaciones_nombres n on n.clave = k.clave
    left join public.dispositivos d on k.clave = 'd:' || d.id
    where k.dia between desde and hasta and k.clave !~ '^u:'
    order by 2, 3;
end $b$ $f$;
  end if;
end $$;

-- 🧭 Planificación y 🔥 Monitoreo de incendios comparten tablas: cada plan es de una u otra según tenga datos.monitoreo
do $$ begin
  if to_regclass('public.operativos') is not null then
    execute $f$ create or replace function public.puede_planificar() returns boolean
      language sql stable security definer set search_path = public as $b$ select public.puede_pagina('planificacion') or public.puede_pagina('incendios') $b$ $f$;
    drop policy if exists "planificadores" on public.operativos;
    create policy "planificadores" on public.operativos for all to authenticated
      using (case when datos ? 'monitoreo' then (select public.puede_pagina('incendios')) else (select public.puede_pagina('planificacion')) end)
      with check (case when datos ? 'monitoreo' then (select public.puede_pagina('incendios')) else (select public.puede_pagina('planificacion')) end);
    -- lo que cuelga de un plan se ve si se ve el plan
    drop policy if exists "planificadores" on public.operativo_enlaces;
    create policy "planificadores" on public.operativo_enlaces for all to authenticated
      using (exists (select 1 from public.operativos o where o.id = operativo_id)) with check (exists (select 1 from public.operativos o where o.id = operativo_id));
    if to_regclass('public.operativo_aportes') is not null then
      drop policy if exists "planificadores" on public.operativo_aportes;
      create policy "planificadores" on public.operativo_aportes for all to authenticated
        using (exists (select 1 from public.operativos o where o.id = operativo_id)) with check (exists (select 1 from public.operativos o where o.id = operativo_id));
    end if;
    if to_regclass('public.operativo_trazas') is not null then
      drop policy if exists "planificadores" on public.operativo_trazas;
      create policy "planificadores" on public.operativo_trazas for all to authenticated
        using (exists (select 1 from public.operativos o where o.id = operativo_id)) with check (exists (select 1 from public.operativos o where o.id = operativo_id));
    end if;
  end if;
end $$;

-- 🚨 Emergencias: sin el permiso, una cuenta ve lo mismo que el público (sin prácticas ni fotos) y no puede cambiar nada
do $$ declare t text; publico text; begin
  if to_regclass('public.incidentes') is not null then
    foreach t in array array['incidentes', 'actualizaciones', 'medios'] loop
      publico := case t when 'incidentes' then $c$ coalesce((datos->>'practica')::boolean, false) = false $c$
        when 'actualizaciones' then $c$ exists (select 1 from public.incidentes i where i.id = incidente_id) $c$
        else $c$ tipo like 'video/%' and exists (select 1 from public.incidentes i where i.id = incidente_id) $c$ end;
      execute format('drop policy if exists "equipo" on public.%I', t);
      execute format('drop policy if exists "cuenta ve" on public.%I', t);
      execute format('create policy "equipo" on public.%I for all to authenticated using ((select public.puede_pagina(''emergencias''))) with check ((select public.puede_pagina(''emergencias'')))', t);
      execute format('create policy "cuenta ve" on public.%I for select to authenticated using (%s)', t, publico);
    end loop;
    drop policy if exists "equipo incidentes" on storage.objects;
    create policy "equipo incidentes" on storage.objects for all to authenticated
      using (bucket_id = 'incidentes' and (select public.puede_pagina('emergencias'))) with check (bucket_id = 'incidentes' and (select public.puede_pagina('emergencias')));
    drop policy if exists "cuenta ve videos" on storage.objects;
    create policy "cuenta ve videos" on storage.objects for select to authenticated
      using (bucket_id = 'incidentes' and exists (select 1 from public.medios m where m.ruta = storage.objects.name and m.tipo like 'video/%'));
  end if;
  if to_regclass('public.modelos3d') is not null then
    foreach t in array array['modelos3d', 'modelo3d_notas', 'modelo3d_enlaces'] loop
      if to_regclass('public.' || t) is null then continue; end if;
      execute format('drop policy if exists "equipo" on public.%I', t);
      execute format('create policy "equipo" on public.%I for all to authenticated using ((select public.puede_pagina(''emergencias''))) with check ((select public.puede_pagina(''emergencias'')))', t);
    end loop;
    drop policy if exists "equipo modelos3d" on storage.objects;
    create policy "equipo modelos3d" on storage.objects for all to authenticated
      using (bucket_id = 'modelos3d' and (select public.puede_pagina('emergencias'))) with check (bucket_id = 'modelos3d' and (select public.puede_pagina('emergencias')));
  end if;
end $$;

-- 📅 Actividades internas del calendario: sin el permiso, la cuenta ve solo las públicas. Quien edita el calendario las ve siempre.
do $$ begin
  if to_regclass('public.actividades') is not null and exists (select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'actividades' and column_name = 'interna') then
    drop policy if exists "equipo ve todo" on public.actividades;
    drop policy if exists "ver actividades" on public.actividades;
    create policy "equipo ve todo" on public.actividades for select to authenticated
      using ((select public.puede_pagina('internas')) or (select public.puede_calendario()) or (coalesce(tipo, '') not in ('reunion', 'salida') and not interna));
    drop policy if exists "equipo ve documentos calendario" on storage.objects;
    create policy "equipo ve documentos calendario" on storage.objects for select to authenticated
      using (bucket_id = 'calendario-docs' and ((select public.puede_pagina('internas')) or (select public.puede_calendario())));
  end if;
end $$;

-- 📣 Las funciones enviar-alerta y enviar-sms revisan el permiso con la clave de servicio
grant select on public.acceso_paginas to service_role;

-- 0e. Voluntarios que entran con su número (reportar.sql), sin cuenta. Igual que arriba: '-reportar' = se le quitó.
create table if not exists public.acceso_voluntarios (
  persona uuid not null references public.personas(id) on delete cascade,
  pagina  text not null,
  creado  timestamptz not null default now(),
  primary key (persona, pagina)
);
alter table public.acceso_voluntarios enable row level security;
revoke all on public.acceso_voluntarios from anon, authenticated;

-- Lo que puede abrir quien entró con su número en este celular (t = la clave larga que guarda el celular)
create or replace function public.voluntario_paginas(t text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_id uuid; v_nombre text;
begin
  if to_regprocedure('public.reportar_persona(text)') is null or t is null then return null; end if;
  execute 'select id, nombre from public.reportar_persona($1)' into v_id, v_nombre using t;
  if v_id is null then return null; end if;
  return jsonb_build_object('nombre', v_nombre, 'paginas', (select coalesce(jsonb_agg(x), '[]') from unnest(public.permisos_voluntario_lista()) x
    where case when x = 'reportar' then not exists (select 1 from public.acceso_voluntarios a where a.persona = v_id and a.pagina = '-reportar')
               else exists (select 1 from public.acceso_voluntarios a where a.persona = v_id and a.pagina = x) end));
end $$;
revoke all on function public.voluntario_paginas(text) from public;
grant execute on function public.voluntario_paginas(text) to anon, authenticated;

-- Todo lo que puede abrir la cuenta que pregunta, en una sola consulta
create or replace function public.mis_permisos() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('jefe', public.puede_permisos(), 'paginas', (select coalesce(jsonb_agg(x), '[]')
    from unnest(public.permisos_en_prueba() || public.permisos_abiertos() || array['mapas', 'vehiculos', 'historial', 'planificacion', 'incendios']) x
    where public.puede_pagina(x) or (x = any (public.permisos_en_prueba()) and public.puede_permisos())));
$$;
revoke all on function public.mis_permisos() from public, anon;
grant execute on function public.mis_permisos() to authenticated;

-- 📍 Reportar: la base de datos no acepta el reporte de quien no tiene el permiso
create or replace function public.reportes_permiso() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.cuenta is not null and exists (select 1 from public.acceso_paginas where user_id = new.cuenta and pagina = '-reportar')
     or new.cuenta is null and exists (select 1 from public.acceso_voluntarios where persona = new.persona and pagina = '-reportar') then
    raise exception 'No tiene permiso para enviar reportes. Consulte a su coordinador.'; end if;
  return new;
end $$;
revoke all on function public.reportes_permiso() from public, anon, authenticated;
do $$ begin
  if to_regclass('public.reportes') is not null then
    drop trigger if exists reportes_permiso on public.reportes;
    create trigger reportes_permiso before insert on public.reportes for each row execute function public.reportes_permiso();
  end if;
end $$;

-- Para la pestaña Voluntarios de 🔑 Permisos
create or replace function public.permisos_voluntarios() returns table (persona uuid, paginas text[])
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.puede_permisos() then raise exception 'Solo el administrador principal puede ver los permisos'; end if;
  return query select a.persona, array_agg(a.pagina) from public.acceso_voluntarios a group by a.persona;
end $$;
create or replace function public.permisos_voluntario_cambiar(personas uuid[], permiso text, valor boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.puede_permisos() then raise exception 'Solo el administrador principal puede cambiar permisos'; end if;
  if permiso is null or not permiso = any (public.permisos_voluntario_lista()) then raise exception 'Permiso desconocido para voluntarios: %', permiso; end if;
  if (permiso = 'reportar') <> valor then
    insert into public.acceso_voluntarios (persona, pagina) select p.id, case when permiso = 'reportar' then '-reportar' else permiso end
      from public.personas p where p.id = any (personas) on conflict do nothing;
  else
    delete from public.acceso_voluntarios a where a.persona = any (personas) and a.pagina = case when permiso = 'reportar' then '-reportar' else permiso end;
  end if;
end $$;
revoke all on function public.permisos_voluntarios(), public.permisos_voluntario_cambiar(uuid[], text, boolean) from public, anon;
grant execute on function public.permisos_voluntarios(), public.permisos_voluntario_cambiar(uuid[], text, boolean) to authenticated;

-- 1. Lista de cuentas con sus permisos
drop function if exists public.permisos_cuentas();
create or replace function public.permisos_cuentas() returns table (
  user_id uuid, email text, nombre text, creado timestamptz, ultimo_ingreso timestamptz, confirmado boolean,
  admin boolean, calendario boolean, mapas boolean, vehiculos boolean, historial boolean,
  analisis boolean, vigias boolean, convocatorias boolean, permisos boolean, bloqueado boolean, paginas text[])
language plpgsql stable security definer set search_path = public, auth as $$
declare has_an boolean := to_regclass('public.analistas') is not null;
        has_vg boolean := to_regclass('public.vigias_acceso') is not null;
        has_pf boolean := to_regclass('public.perfiles') is not null;
        has_cv boolean := to_regclass('public.convocatorias_acceso') is not null;
begin
  if not public.puede_permisos() then raise exception 'Solo el administrador principal puede ver los permisos'; end if;
  return query execute format($q$
    select u.id, u.email::text, %s, u.created_at, u.last_sign_in_at, u.email_confirmed_at is not null,
      exists (select 1 from public.admins x where x.user_id = u.id),
      exists (select 1 from public.calendario_editores x where x.user_id = u.id),
      exists (select 1 from public.acceso_paginas x where x.user_id = u.id and x.pagina = 'mapas'),
      exists (select 1 from public.acceso_paginas x where x.user_id = u.id and x.pagina = 'vehiculos'),
      exists (select 1 from public.acceso_paginas x where x.user_id = u.id and x.pagina = 'historial'),
      %s, %s, %s,
      exists (select 1 from public.permisos_admin x where x.user_id = u.id),
      coalesce(u.banned_until > now(), false),
      array(select x.pagina from public.acceso_paginas x where x.user_id = u.id)
    from auth.users u
    where u.deleted_at is null
    order by u.email $q$,
    case when has_pf then '(select nullif(trim(p.nombre), '''') from public.perfiles p where p.user_id = u.id)' else 'null::text' end,
    case when has_an then 'exists (select 1 from public.analistas x where x.user_id = u.id)' else 'false' end,
    case when has_vg then 'exists (select 1 from public.vigias_acceso x where x.user_id = u.id)' else 'false' end,
    case when has_cv then 'exists (select 1 from public.convocatorias_acceso x where x.user_id = u.id)' else 'false' end);
end $$;
revoke all on function public.permisos_cuentas() from public, anon;
grant execute on function public.permisos_cuentas() to authenticated;

-- 2. Dar o quitar un permiso. permiso: admin | calendario | mapas | vehiculos | historial | planificacion | incendios | emergencias | alertas | reportar | internas | analisis | vigias | convocatorias | permisos | bloqueado
--    y las páginas en prueba (public.permisos_en_prueba)
create or replace function public.permisos_cambiar(cuenta uuid, permiso text, valor boolean) returns void
language plpgsql security definer set search_path = public, auth as $$
declare t text;
begin
  if not public.puede_permisos() then raise exception 'Solo el administrador principal puede cambiar permisos'; end if;
  if not exists (select 1 from auth.users where id = cuenta) then raise exception 'Esa cuenta no existe'; end if;
  if cuenta = auth.uid() and not valor and permiso = 'permisos' then raise exception 'No puede quitarse a sí mismo el acceso a esta página'; end if;
  if cuenta = auth.uid() and valor and permiso = 'bloqueado' then raise exception 'No puede bloquear su propia cuenta'; end if;
  if permiso = 'bloqueado' then
    update auth.users set banned_until = case when valor then 'infinity'::timestamptz else null end where id = cuenta;
    return;
  end if;
  if permiso = any (public.permisos_abiertos()) then   -- abiertos: se guarda lo que se quita
    if valor then delete from public.acceso_paginas where user_id = cuenta and pagina = '-' || permiso;
    else insert into public.acceso_paginas (user_id, pagina) values (cuenta, '-' || permiso) on conflict do nothing; end if;
    return;
  end if;
  if permiso in ('mapas', 'vehiculos', 'historial', 'planificacion', 'incendios') or permiso = any (public.permisos_en_prueba()) then
    if valor then insert into public.acceso_paginas (user_id, pagina) values (cuenta, permiso) on conflict do nothing;
    else delete from public.acceso_paginas where user_id = cuenta and pagina = permiso; end if;
    return;
  end if;
  t := case permiso when 'admin' then 'admins' when 'calendario' then 'calendario_editores' when 'analisis' then 'analistas' when 'vigias' then 'vigias_acceso'
                    when 'convocatorias' then 'convocatorias_acceso' when 'permisos' then 'permisos_admin' end;
  if t is null then raise exception 'Permiso desconocido: %', permiso; end if;
  if to_regclass('public.' || t) is null then raise exception 'Falta correr el SQL que crea public.% (%)', t,
    case t when 'analistas' then 'analisis.sql' when 'vigias_acceso' then 'vigias.sql' when 'convocatorias_acceso' then 'convocatorias.sql'
           else 'ubicaciones.sql' end; end if;
  if valor then execute format('insert into public.%I (user_id) values ($1) on conflict do nothing', t) using cuenta;
  else execute format('delete from public.%I where user_id = $1', t) using cuenta; end if;
end $$;
revoke all on function public.permisos_cambiar(uuid, text, boolean) from public, anon;
grant execute on function public.permisos_cambiar(uuid, text, boolean) to authenticated;

-- 3. Vincular (o desvincular, cuenta = null) una persona de la lista de voluntarios/funcionarios con una cuenta
create or replace function public.permisos_vincular(persona uuid, cuenta uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.puede_permisos() then raise exception 'Solo el administrador principal puede vincular cuentas'; end if;
  if cuenta is not null then update public.personas set user_id = null where user_id = cuenta and id <> persona; end if;
  update public.personas set user_id = cuenta, actualizado = now() where id = persona;
end $$;
revoke all on function public.permisos_vincular(uuid, uuid) from public, anon;
grant execute on function public.permisos_vincular(uuid, uuid) to authenticated;
