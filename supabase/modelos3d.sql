-- SAT Tolima: modelos 3D de dron en los eventos.
-- Pegue todo este archivo en Supabase > SQL Editor > New query y pulse "Run". Se puede correr más de una vez.
-- Como las fotos, los modelos y sus mediciones son solo del equipo (cuentas con sesión iniciada).

create table if not exists public.modelos3d (
  id           text primary key,
  incidente_id text not null references public.incidentes(id) on delete cascade,
  nombre       text not null,
  formato      text not null,     -- glb, gltf, obj, ply, las, laz, zip, enlace, sketchfab
  ruta         text,              -- archivo en el bucket "modelos3d" (vacío si es un enlace)
  enlace       text,              -- enlace externo (Dropbox, Sketchfab, otro servidor)
  tamano       bigint,            -- bytes
  ajustes      jsonb not null default '{}'::jsonb,   -- eje vertical, escala, vista inicial
  autor        text,
  creado       timestamptz not null default now()
);
create index if not exists modelos3d_incidente on public.modelos3d(incidente_id);

-- Notas, distancias, alturas y áreas dibujadas sobre el modelo (una fila por elemento, así dos
-- personas pueden trabajar a la vez sin pisarse).
create table if not exists public.modelo3d_notas (
  id        text primary key,
  modelo_id text not null references public.modelos3d(id) on delete cascade,
  tipo      text not null,        -- nota, distancia, altura, area
  puntos    jsonb not null,       -- [[x,y,z], …] en coordenadas del modelo
  texto     text,
  color     text,
  valor     double precision,     -- metros o m², ya con la escala del modelo
  autor     text,
  creado    timestamptz not null default now()
);
create index if not exists modelo3d_notas_modelo on public.modelo3d_notas(modelo_id, creado);

alter table public.modelos3d      enable row level security;
alter table public.modelo3d_notas enable row level security;
drop policy if exists "equipo" on public.modelos3d;
drop policy if exists "equipo" on public.modelo3d_notas;
create policy "equipo" on public.modelos3d      for all to authenticated using (true) with check (true);
create policy "equipo" on public.modelo3d_notas for all to authenticated using (true) with check (true);
grant select, insert, update, delete on public.modelos3d, public.modelo3d_notas to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.modelos3d, public.modelo3d_notas;
exception when duplicate_object then null; end $$;

-- Archivos: bucket privado. En el plan gratis el máximo por archivo es 50 MB (en Pro se puede subir
-- este límite, por ejemplo a 2 GB: cambie 52428800 por 2147483648).
insert into storage.buckets (id, name, public, file_size_limit) values ('modelos3d', 'modelos3d', false, 52428800)
on conflict (id) do update set file_size_limit = excluded.file_size_limit;

drop policy if exists "equipo modelos3d" on storage.objects;
create policy "equipo modelos3d" on storage.objects for all to authenticated
  using (bucket_id = 'modelos3d') with check (bucket_id = 'modelos3d');
