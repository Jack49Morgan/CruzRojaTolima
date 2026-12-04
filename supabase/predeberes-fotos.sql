-- 📷 Fotos de las novedades de los predeberes: el conductor toma la foto con el celular al marcar "No cumple" o al
-- escribir una novedad, y se sube al guardar los predeberes. Las fotos son privadas: solo los coordinadores
-- (public.admins) las ven, con el enlace que trae la descarga de predeberes.
-- Pegue esto en Supabase > SQL Editor > New query y pulse Run. Se puede correr más de una vez. Requiere predeberes.sql.

-- cada inspección tiene una clave secreta para sus fotos (la recibe solo quien tiene la clave del QR del vehículo)
alter table public.predeberes add column if not exists foto_clave uuid not null default gen_random_uuid();

-- carpeta privada: hasta 5 MB por foto
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('predeberes', 'predeberes', false, 5242880, array['image/jpeg','image/png','image/webp','image/heic'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- la clave de fotos de una inspección: con la clave del QR del vehículo y solo en las 2 horas después de guardarla
create or replace function public.predeber_foto_clave(clave text, id bigint) returns uuid
language plpgsql security definer set search_path = public as $$
declare d public.dispositivos; k uuid;
begin
  d := public.vehiculo_por_clave(clave);
  if d.id is null then raise exception 'Clave de vehículo no válida'; end if;
  select p.foto_clave into k from public.predeberes p
  where p.id = predeber_foto_clave.id and p.dispositivo = d.id and p.creado > now() - interval '2 hours';
  if k is null then raise exception 'Ya no se pueden agregar fotos a esos predeberes'; end if;
  return k;
end $$;
revoke all on function public.predeber_foto_clave(text, bigint) from public;
grant execute on function public.predeber_foto_clave(text, bigint) to anon, authenticated;

-- una foto se puede subir a "<id>/<clave de fotos>/<archivo>.jpg" de una inspección de las últimas 2 horas, hasta 12 por inspección
create or replace function public.predeber_foto_ok(ruta text) returns boolean
language plpgsql stable security definer set search_path = public, storage as $$
declare pid bigint;
begin
  if ruta !~ '^\d{1,15}/[0-9a-f-]{36}/[\w-]{1,60}\.jpg$' then return false; end if;
  pid := split_part(ruta, '/', 1)::bigint;
  return exists (select 1 from public.predeberes p where p.id = pid and p.foto_clave::text = split_part(ruta, '/', 2)
                   and p.creado > now() - interval '2 hours')
     and (select count(*) from storage.objects o where o.bucket_id = 'predeberes' and o.name like pid || '/%') < 12;
end $$;
revoke all on function public.predeber_foto_ok(text) from public;
grant execute on function public.predeber_foto_ok(text) to anon, authenticated;

drop policy if exists "conductores suben fotos predeberes" on storage.objects;
create policy "conductores suben fotos predeberes" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'predeberes' and public.predeber_foto_ok(name));
drop policy if exists "coordinadores ven fotos predeberes" on storage.objects;
create policy "coordinadores ven fotos predeberes" on storage.objects for select to authenticated
  using (bucket_id = 'predeberes' and public.es_admin());

-- para la descarga: las fotos de cada inspección en esas fechas (solo coordinadores)
create or replace function public.predeberes_fotos(desde date, hasta date) returns table (predeber bigint, rutas text[])
language plpgsql stable security definer set search_path = public, storage as $$
begin
  if not public.es_admin() then raise exception 'Solo un coordinador puede ver las fotos de los predeberes'; end if;
  return query select p.id, array_agg(o.name order by o.name)
    from public.predeberes p join storage.objects o on o.bucket_id = 'predeberes' and o.name like p.id || '/%'
    where p.dia between desde and hasta group by p.id;
end $$;
revoke all on function public.predeberes_fotos(date, date) from public, anon;
grant execute on function public.predeberes_fotos(date, date) to authenticated;
