-- SAT Tolima: 📍 Reportar (reportar.html). Los voluntarios eligen su nombre y entran con su número de voluntario, sin correo,
-- (o con la cuenta del tablero, si la tienen) y envían un reporte rápido (lluvia, incendio, accidente…) que sale en el tablero durante 6 horas y luego queda archivado.
-- Requiere calendario-personas.sql (public.personas), ubicaciones.sql (public.es_admin) y permisos.sql (public.puede_permisos).
-- Pegue todo este archivo en Supabase > SQL Editor > New query y pulse "Run". Se puede correr más de una vez.

-- 1. Opciones. Para cambiarlas, por ejemplo:
--      update public.reportes_config set publico_nombre = false;  -- solo el equipo con sesión ve el nombre de quien reportó
--      update public.reportes_config set publico_foto = false;    -- lo mismo con la foto
--      update public.reportes_config set publico_nota = false;    -- lo mismo con el comentario escrito
--      update public.reportes_config set horas = 12;              -- vigencia de los reportes nuevos
create table if not exists public.reportes_config (
  id             boolean primary key default true check (id),
  publico_nombre boolean not null default true,
  publico_foto   boolean not null default true,
  publico_nota   boolean not null default true,
  horas          integer not null default 6 check (horas between 1 and 72)
);
-- Jack 2026-12-27: los reportes son públicos, con nombre y foto
insert into public.reportes_config (id) values (true) on conflict do nothing;
alter table public.reportes_config enable row level security;
revoke all on public.reportes_config from anon, authenticated;

-- 2. Reportes. No se borran al vencer: dejan de salir en el tablero y el equipo los sigue viendo en el archivo.
create table if not exists public.reportes (
  id          uuid primary key,
  persona     uuid references public.personas(id) on delete set null,
  nombre      text not null,                       -- copia: el archivo la conserva aunque la persona se retire
  carne       text,
  tipo        text not null check (tipo in ('lluvia','creciente','incendio','accidente','deslizamiento','vendaval','otro')),
  detalle     jsonb not null default '{}',         -- códigos de reportar-tipos.js
  nota        text check (length(nota) <= 300),
  lat         double precision not null check (lat between 2.5 and 5.7),     -- Tolima y sus bordes
  lon         double precision not null check (lon between -76.6 and -74.1),
  precision_m real,
  foto        text unique,                         -- ruta en el bucket privado "reportes"
  creado      timestamptz not null default now(),
  vence       timestamptz not null,
  retirado    timestamptz,                         -- quitado antes de vencer
  retirado_por text
);
-- quien reporta con su cuenta del tablero (sin elegir nombre ni escribir número)
alter table public.reportes add column if not exists cuenta uuid references auth.users(id) on delete set null;
create index if not exists reportes_vence on public.reportes (vence);
create index if not exists reportes_creado on public.reportes (creado desc);
alter table public.reportes enable row level security;
revoke all on public.reportes from anon, authenticated;   -- todo pasa por las funciones de abajo

-- 3. Ingresos: el celular guarda una clave larga al azar; aquí solo queda su huella
create table if not exists public.reportes_sesiones (
  huella  text primary key,
  persona uuid not null references public.personas(id) on delete cascade,
  creado  timestamptz not null default now()
);
create table if not exists public.reportes_intentos (   -- intentos fallidos, para frenar a quien quiera adivinar
  id bigint generated always as identity primary key, persona uuid not null, ip text, creado timestamptz not null default now()
);
create index if not exists reportes_intentos_creado on public.reportes_intentos (creado);
alter table public.reportes_sesiones enable row level security;
alter table public.reportes_intentos enable row level security;
revoke all on public.reportes_sesiones, public.reportes_intentos from anon, authenticated;

create or replace function public.reportar_huella(t text) returns text
language sql immutable set search_path = pg_catalog as $$ select encode(sha256(convert_to(t, 'UTF8')), 'hex') $$;
-- "0123", "123" y " 123 " son el mismo número
create or replace function public.reportar_num(t text) returns text
language sql immutable set search_path = pg_catalog as $$ select ltrim(regexp_replace(upper(coalesce(t, '')), '[^A-Z0-9]', '', 'g'), '0') $$;
create or replace function public.reportar_persona(t text) returns public.personas
language sql stable security definer set search_path = public as $$
  select p.* from public.reportes_sesiones s join public.personas p on p.id = s.persona
   where s.huella = public.reportar_huella(t) and length(t) >= 40 and p.activo;
$$;
revoke all on function public.reportar_huella(text), public.reportar_num(text), public.reportar_persona(text) from public, anon, authenticated;

-- La lista para elegir el nombre. La página es pública: se busca con 3 letras o más y salen hasta 8 nombres,
-- para que nadie se baje la lista completa de voluntarios. El número (carné) nunca sale de aquí.
create or replace function public.reportar_plano(t text) returns text
language sql immutable set search_path = pg_catalog as $$ select translate(lower(coalesce(t, '')), 'áéíóúüñ', 'aeiouun') $$;
create or replace function public.reportar_nombres(p_texto text) returns table (id uuid, nombre text)
language sql stable security definer set search_path = public as $$
  with q as (select array_remove(regexp_split_to_array(regexp_replace(public.reportar_plano(left(p_texto, 80)), '[^a-z0-9 ]', '', 'g'), ' +'), '') as ps)
  select p.id, p.nombre from public.personas p, q
   where p.activo and public.reportar_num(p.carne) <> '' and length(array_to_string(q.ps, '')) >= 3
     and not exists (select 1 from unnest(q.ps) w where ' ' || public.reportar_plano(p.nombre) not like '% ' || w || '%')
   order by p.nombre limit 8;
$$;

revoke all on function public.reportar_plano(text) from public, anon, authenticated;

-- Entra quien elige su nombre y escribe su número de voluntario.
-- Los errores se devuelven (no se lanzan): un "raise" desharía el registro del intento fallido
create or replace function public.reportar_entrar(p_persona uuid, p_numero text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare p public.personas; t text; v_ip text; h json;
begin
  h := nullif(current_setting('request.headers', true), '')::json;
  v_ip := coalesce(h ->> 'cf-connecting-ip', trim(split_part(h ->> 'x-forwarded-for', ',', 1)));
  if p_persona is null then return jsonb_build_object('error', 'Elija su nombre de la lista.'); end if;
  if (select count(*) from public.reportes_intentos where persona = p_persona and creado > now() - interval '1 hour') >= 5
     or (select count(*) from public.reportes_intentos where persona = p_persona and creado > now() - interval '1 day') >= 15
     or (v_ip is not null and (select count(*) from public.reportes_intentos where ip = v_ip and creado > now() - interval '1 hour') >= 30) then
    return jsonb_build_object('error', 'Demasiados intentos. Espere una hora o hable con su coordinador.');
  end if;
  select * into p from public.personas x
   where x.id = p_persona and x.activo and public.reportar_num(x.carne) <> '' and public.reportar_num(x.carne) = public.reportar_num(p_numero);
  if p.id is null then
    insert into public.reportes_intentos (persona, ip) values (p_persona, v_ip);
    delete from public.reportes_intentos where creado < now() - interval '2 days';
    return jsonb_build_object('error', 'Ese número no corresponde a ese nombre. Revíselo o hable con su coordinador.');
  end if;
  t := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.reportes_sesiones (huella, persona) values (public.reportar_huella(t), p.id);
  return jsonb_build_object('t', t, 'nombre', p.nombre);
end $$;

-- Con sesión del tablero no se pide número. Nombre: la persona vinculada en 🔑 Permisos, si no el de 👤 Mi perfil,
-- si no "Mi nombre" de la cuenta y, a falta de todo, lo que va antes de la @ (nunca el correo: el reporte es público).
create or replace function public.reportar_yo() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.personas; n text;
begin
  if auth.uid() is null then return null; end if;
  select * into p from public.personas where user_id = auth.uid();
  n := nullif(trim(p.nombre), '');
  if n is null and to_regclass('public.perfiles') is not null then
    execute 'select nullif(trim(nombre), '''') from public.perfiles where user_id = $1' into n using auth.uid(); end if;
  if n is null then select coalesce(nullif(trim(u.raw_user_meta_data ->> 'handle'), ''), split_part(u.email, '@', 1)) into n
    from auth.users u where u.id = auth.uid(); end if;
  if n is null then return null; end if;
  return jsonb_build_object('nombre', split_part(n, '@', 1), 'persona', p.id, 'carne', p.carne);
end $$;

create or replace function public.reportar_salir(t text) returns void
language sql volatile security definer set search_path = public as $$
  delete from public.reportes_sesiones where huella = public.reportar_huella(t);
$$;

-- p_id lo pone el celular: si la señal se cae y se reintenta, no queda repetido
create or replace function public.reportar_enviar(t text, p_id uuid, p_tipo text, p_detalle jsonb, p_nota text,
  p_lat double precision, p_lon double precision, p_precision real default null, p_foto boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare p public.personas; r public.reportes; yo jsonb; c uuid;   -- c = cuenta, solo cuando no se entró con número
begin
  p := public.reportar_persona(t);
  if p.id is null then
    yo := public.reportar_yo();
    if yo is not null then c := auth.uid(); p.id := (yo ->> 'persona')::uuid; p.nombre := yo ->> 'nombre'; p.carne := yo ->> 'carne'; end if;
  end if;
  if p.nombre is null then return jsonb_build_object('error', 'Vuelva a entrar con su número de voluntario.', 'salir', true); end if;
  select * into r from public.reportes where id = p_id;
  if r.id is not null then
    if not (coalesce(r.persona = p.id, false) or coalesce(r.cuenta = c, false)) then return jsonb_build_object('error', 'Ese reporte es de otra persona.'); end if;
    return jsonb_build_object('id', r.id, 'foto', r.foto, 'creado', r.creado, 'vence', r.vence);
  end if;
  if (select count(*) from public.reportes where (persona = p.id or cuenta = c) and creado > now() - interval '1 hour') >= 12 then
    return jsonb_build_object('error', 'Lleva 12 reportes en la última hora. Espere un rato o llame a su coordinador.'); end if;
  if jsonb_typeof(coalesce(p_detalle, '{}')) <> 'object' or length(p_detalle::text) > 600 then
    return jsonb_build_object('error', 'El detalle del reporte no es válido.'); end if;
  if p_lat is null or p_lon is null or p_lat not between 2.5 and 5.7 or p_lon not between -76.6 and -74.1 then
    return jsonb_build_object('error', 'La ubicación queda fuera del Tolima. Mueva el punto en el mapa.'); end if;
  insert into public.reportes (id, persona, cuenta, nombre, carne, tipo, detalle, nota, lat, lon, precision_m, foto, vence)
  values (p_id, p.id, c, p.nombre, p.carne, p_tipo, coalesce(p_detalle, '{}'), nullif(left(trim(p_nota), 300), ''), p_lat, p_lon, p_precision,
    case when p_foto then p_id || '/' || replace(gen_random_uuid()::text, '-', '') || '.jpg' end,
    now() + make_interval(hours => (select horas from public.reportes_config)))
  returning * into r;
  return jsonb_build_object('id', r.id, 'foto', r.foto, 'creado', r.creado, 'vence', r.vence);
end $$;

-- "Me equivoqué": quien reportó puede quitar su propio reporte
create or replace function public.reportar_retirar(t text, p_id uuid) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare p public.personas;
begin
  p := public.reportar_persona(t);
  update public.reportes set retirado = now(), retirado_por = 'Quien reportó' where id = p_id and retirado is null
    and (persona = p.id or cuenta = auth.uid());
  return found;
end $$;

-- 4. El tablero. Sin sesión: solo los vigentes, con lo que diga reportes_config (nombre, foto y comentario).
--    Con sesión del equipo: todo, y con p_archivo = true también los vencidos o quitados, de a 100 (p_antes = fecha del último).
create or replace function public.reportes_ver(p_archivo boolean default false, p_antes timestamptz default null)
returns table (id uuid, tipo text, detalle jsonb, lat double precision, lon double precision, precision_m real,
  creado timestamptz, vence timestamptz, nombre text, nota text, foto text, retirado timestamptz, retirado_por text)
language sql stable security definer set search_path = public as $$
  select r.id, r.tipo, r.detalle, r.lat, r.lon, r.precision_m, r.creado, r.vence,
    case when e.eq or c.publico_nombre then r.nombre end,
    case when e.eq or c.publico_nota then r.nota end, case when e.eq or c.publico_foto then r.foto end,
    r.retirado, case when e.eq then r.retirado_por end
  from public.reportes r cross join public.reportes_config c cross join (select auth.uid() is not null as eq) e
  where case when p_archivo then e.eq and (r.vence <= now() or r.retirado is not null) and (p_antes is null or r.creado < p_antes)
             else r.vence > now() and r.retirado is null end
  order by r.creado desc limit case when p_archivo then 100 else 300 end;
$$;

-- Un administrador del tablero puede archivar un reporte antes de tiempo (o devolverlo mientras no haya vencido)
create or replace function public.reportes_archivar(p_id uuid, p_valor boolean default true) returns boolean
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.es_admin() then raise exception 'Solo un administrador puede archivar reportes'; end if;
  update public.reportes set retirado = case when p_valor then now() end, retirado_por = case when p_valor then 'Administrador' end where id = p_id;
  return found;
end $$;

-- Eliminar del todo, también del archivo: solo el administrador principal (el de 🔑 Permisos). No se puede deshacer.
-- La foto la borra antes el tablero (política "eliminar fotos de reportes").
create or replace function public.reportes_eliminar(p_id uuid) returns boolean
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.puede_permisos() then raise exception 'Solo el administrador principal puede eliminar reportes'; end if;
  delete from public.reportes where id = p_id;
  return found;
end $$;
revoke all on function public.reportes_eliminar(uuid) from public, anon;
grant execute on function public.reportes_eliminar(uuid) to authenticated;

revoke all on function public.reportar_nombres(text), public.reportar_entrar(uuid, text), public.reportar_salir(text),
  public.reportar_enviar(text, uuid, text, jsonb, text, double precision, double precision, real, boolean),
  public.reportar_retirar(text, uuid), public.reportes_ver(boolean, timestamptz), public.reportes_archivar(uuid, boolean) from public, anon;
grant execute on function public.reportar_nombres(text), public.reportar_entrar(uuid, text), public.reportar_salir(text),
  public.reportar_enviar(text, uuid, text, jsonb, text, double precision, double precision, real, boolean),
  public.reportar_retirar(text, uuid), public.reportes_ver(boolean, timestamptz) to anon, authenticated;
revoke all on function public.reportar_yo() from public, anon;
grant execute on function public.reportar_yo() to authenticated;
grant execute on function public.reportes_archivar(uuid, boolean) to authenticated;

-- 5. Fotos: bucket privado. Sin cuenta solo se puede SUBIR, una vez, a la ruta al azar que dio reportar_enviar y en la primera hora.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('reportes', 'reportes', false, 3145728, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create or replace function public.reportes_foto_subir(ruta text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.reportes where foto = ruta and creado > now() - interval '1 hour');
$$;
create or replace function public.reportes_foto_ver(ruta text) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null or exists (select 1 from public.reportes r, public.reportes_config c
    where c.publico_foto and r.foto = ruta and r.vence > now() and r.retirado is null);
$$;
revoke all on function public.reportes_foto_subir(text), public.reportes_foto_ver(text) from public;
grant execute on function public.reportes_foto_subir(text), public.reportes_foto_ver(text) to anon, authenticated;
drop policy if exists "voluntarios suben foto de reporte" on storage.objects;
create policy "voluntarios suben foto de reporte" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'reportes' and public.reportes_foto_subir(name));
drop policy if exists "ver fotos de reportes" on storage.objects;
create policy "ver fotos de reportes" on storage.objects for select to anon, authenticated
  using (bucket_id = 'reportes' and public.reportes_foto_ver(name));
drop policy if exists "eliminar fotos de reportes" on storage.objects;
create policy "eliminar fotos de reportes" on storage.objects for delete to authenticated
  using (bucket_id = 'reportes' and public.puede_permisos());

notify pgrst, 'reload schema';
