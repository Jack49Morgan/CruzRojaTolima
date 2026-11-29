-- Eventos de práctica (simulacros): solo el equipo los ve y solo los administradores los crean.
-- Un evento es de práctica cuando su casilla "Evento de práctica" está marcada (datos.practica = true).
-- Requiere haber corrido antes schema.sql, publico.sql y ubicaciones.sql (tabla de administradores).
-- Opcional: videos-publicos.sql (si lo corrió, este archivo también oculta los videos de las prácticas).
-- Pegue esto en Supabase > SQL Editor > New query y pulse Run. Se puede correr más de una vez.

create or replace function public.es_practica(inc_id text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (datos->>'practica')::boolean from public.incidentes where id = inc_id), false);
$$;
revoke all on function public.es_practica(text) from public;
grant execute on function public.es_practica(text) to anon, authenticated;

-- 1. La vista pública ya no ve las prácticas, ni sus actualizaciones, ni sus videos
drop policy if exists "publico lee" on public.incidentes;
create policy "publico lee" on public.incidentes for select to anon
  using (coalesce((datos->>'practica')::boolean, false) = false);
drop policy if exists "publico lee" on public.actualizaciones;
create policy "publico lee" on public.actualizaciones for select to anon
  using (not public.es_practica(incidente_id));
do $$ begin
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'medios' and policyname = 'publico ve videos') then
    drop policy "publico ve videos" on public.medios;
    create policy "publico ve videos" on public.medios for select to anon
      using (tipo like 'video/%' and not public.es_practica(incidente_id));
  end if;
  if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'publico ve videos') then
    drop policy "publico ve videos" on storage.objects;
    create policy "publico ve videos" on storage.objects for select to anon
      using (bucket_id = 'incidentes' and exists (
        select 1 from public.medios m where m.ruta = storage.objects.name and m.tipo like 'video/%' and not public.es_practica(m.incidente_id)));
  end if;
end $$;

-- 2. Solo un administrador marca o desmarca "práctica"; el resto del equipo sigue registrando y editando como siempre
create or replace function public.guarda_practica() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  antes boolean := case when tg_op = 'UPDATE' then coalesce((old.datos->>'practica')::boolean, false) else false end;
  ahora boolean := coalesce((new.datos->>'practica')::boolean, false);
begin
  if antes is distinct from ahora and not public.es_admin() then
    raise exception 'Solo un administrador puede marcar o quitar un evento de práctica.';
  end if;
  return new;
end $$;
drop trigger if exists guarda_practica on public.incidentes;
create trigger guarda_practica before insert or update on public.incidentes
  for each row execute function public.guarda_practica();

-- Para deshacer: corra de nuevo publico.sql (y videos-publicos.sql si lo usa) y luego
--   drop trigger guarda_practica on public.incidentes; drop function public.guarda_practica(); drop function public.es_practica(text);
