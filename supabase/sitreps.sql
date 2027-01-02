-- 📄 Sitreps (sitreps.html): situaciones, sus reportes numerados (SITREP 01, 02…) y sus archivos.
-- Ejecute ANTES la versión actual de permisos.sql (trae el interruptor «sitreps» y las funciones puede_permisos y puede_pagina).
-- Pegue todo esto en Supabase > SQL Editor > New query y pulse Run. Se puede ejecutar más de una vez.

-- Quién entra: el administrador principal y las cuentas con «Sitreps» en 🔑 Permisos.
create or replace function public.puede_sitreps() returns boolean
language sql stable security definer set search_path = public as $$
  select public.puede_permisos() or public.puede_pagina('sitreps');
$$;
revoke all on function public.puede_sitreps() from public, anon;
grant execute on function public.puede_sitreps() to authenticated;

-- Una situación (p. ej. «Ataco y Rioblanco») agrupa sus reportes y las emergencias del SAT que la componen.
create table if not exists public.sitrep_situaciones (
  id          uuid primary key default gen_random_uuid(),
  titulo      text not null,
  lugar       text not null default '',
  municipios  jsonb not null default '[]',      -- nombres, como en el mapa del SAT
  emergencias jsonb not null default '[]',      -- identificadores de public.incidentes
  estado      text not null default 'activa' check (estado in ('activa', 'cerrada')),
  autor       text,
  creado      timestamptz not null default now(),
  actualizado timestamptz not null default now()
);

create table if not exists public.sitreps (
  id           uuid primary key default gen_random_uuid(),
  situacion_id uuid not null references public.sitrep_situaciones(id) on delete cascade,
  numero       int  not null check (numero between 1 and 999),
  estado       text not null default 'borrador' check (estado in ('borrador', 'emitido')),
  datos        jsonb not null default '{}',     -- portada y módulos (sitrep-doc.js)
  pdf          text,                            -- el PDF emitido, en el depósito «sitreps»
  autor        text,
  creado       timestamptz not null default now(),
  actualizado  timestamptz not null default now(),
  unique (situacion_id, numero)
);

alter table public.sitrep_situaciones enable row level security;
alter table public.sitreps enable row level security;
revoke all on public.sitrep_situaciones, public.sitreps from anon;
grant select, insert, update, delete on public.sitrep_situaciones, public.sitreps to authenticated;
drop policy if exists "equipo sitreps" on public.sitrep_situaciones;
create policy "equipo sitreps" on public.sitrep_situaciones for all to authenticated
  using ((select public.puede_sitreps())) with check ((select public.puede_sitreps()));
drop policy if exists "equipo sitreps" on public.sitreps;
create policy "equipo sitreps" on public.sitreps for all to authenticated
  using ((select public.puede_sitreps())) with check ((select public.puede_sitreps()));

-- Fotos, mapas y PDF: depósito privado, solo para las mismas cuentas.
insert into storage.buckets (id, name, public, file_size_limit) values ('sitreps', 'sitreps', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;
drop policy if exists "sitreps archivos" on storage.objects;
create policy "sitreps archivos" on storage.objects for all to authenticated
  using (bucket_id = 'sitreps' and (select public.puede_sitreps()))
  with check (bucket_id = 'sitreps' and (select public.puede_sitreps()));

notify pgrst, 'reload schema';
