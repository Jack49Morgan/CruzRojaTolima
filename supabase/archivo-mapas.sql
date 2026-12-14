-- Archivo de mapas: los mapas creados con "🗺️ Mapa para compartir" se guardan aquí (título, destinatario y el enlace completo).
-- El enlace corto (…/m/<id>/) abre siempre la última versión guardada, así que si se edita el mapa, el enlace ya enviado
-- muestra los cambios. Lo ve todo el equipo con sesión; lo edita o borra quien lo creó o un administrador (public.admins).
-- Requiere ubicaciones.sql (función es_admin) y mapas.sql (logo). Pegue esto en Supabase > SQL Editor > New query y pulse Run.

create table if not exists public.mapas (
  id uuid primary key default gen_random_uuid(),
  titulo text not null check (length(titulo) <= 200),
  para text,
  enlace text not null,                 -- lo que va después de "#mapa=" (el mapa completo, comprimido)
  miniatura text,                       -- archivo en el bucket "mapas" (vista previa de 1200 × 630)
  autor text,
  creado_por uuid default auth.uid(),
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now(),
  actualizado_por uuid default auth.uid()
);
alter table public.mapas enable row level security;
grant select, insert, update, delete on public.mapas to authenticated;
grant select on public.mapas to service_role;   -- the site's publishing job reads titles and pictures for link previews

drop policy if exists "equipo ve" on public.mapas;
drop policy if exists "equipo guarda" on public.mapas;
drop policy if exists "autor o admin edita" on public.mapas;
drop policy if exists "autor o admin borra" on public.mapas;
-- if permisos.sql was run, only accounts with "Mapas" in 🔑 Permisos (public.puede_pagina('mapas')); otherwise the whole team
do $$ declare a text := case when to_regprocedure('public.puede_pagina(text)') is not null then 'public.puede_pagina(''mapas'')' else 'true' end;
begin
  execute format('create policy "equipo ve" on public.mapas for select to authenticated using (%s)', a);
  execute format('create policy "equipo guarda" on public.mapas for insert to authenticated with check (creado_por = auth.uid() and %s)', a);
  execute format('create policy "autor o admin edita" on public.mapas for update to authenticated
    using (%s and (creado_por = auth.uid() or public.es_admin())) with check (true)', a);
  execute format('create policy "autor o admin borra" on public.mapas for delete to authenticated using (%s and (creado_por = auth.uid() or public.es_admin()))', a);
end $$;

-- quien tiene el enlace corto (sin sesión) solo puede pedir ESE mapa por su id; no puede listar el archivo
create or replace function public.mapa_enlace(p_id uuid) returns text
  language sql stable security definer set search_path = public as $$ select enlace from public.mapas where id = p_id $$;
revoke all on function public.mapa_enlace(uuid) from public;
grant execute on function public.mapa_enlace(uuid) to anon, authenticated;

-- miniaturas: públicas (WhatsApp y otros las leen para la vista previa); solo el equipo las sube o borra
insert into storage.buckets (id, name, public) values ('mapas', 'mapas', true) on conflict (id) do update set public = true;
drop policy if exists "equipo miniaturas" on storage.objects;
do $$ declare a text := case when to_regprocedure('public.puede_pagina(text)') is not null then ' and public.puede_pagina(''mapas'')' else '' end;
begin
  execute format('create policy "equipo miniaturas" on storage.objects for all to authenticated
    using (bucket_id = ''mapas''%1$s) with check (bucket_id = ''mapas''%1$s)', a);
end $$;
