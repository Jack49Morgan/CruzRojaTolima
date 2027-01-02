-- SAT Tolima: Planificación de operativo (planificador 2D con ortomosaicos, fotos, zonas y datos del operativo).
-- Requiere ubicaciones.sql (la función es_admin() y la tabla public.admins).
-- Pegue todo en Supabase > SQL Editor > New query y pulse "Run". Se puede correr más de una vez.
--
-- POR AHORA EN PRUEBA: solo los administradores (public.admins) ven, crean y editan planes.
-- Quien recibe un enlace compartido (sin cuenta) ve el plan en SOLO LECTURA mientras el enlace esté vigente.
-- Para abrirlo luego a todo el equipo, cambie public.puede_planificar() para que devuelva auth.uid() is not null.

-- (Desde el 02-01-2027 lo decide 🔑 Permisos: permisos.sql cambia esta función y las políticas. Si vuelve a ejecutar este archivo, ejecute después permisos.sql.)
do $$ begin
  if to_regprocedure('public.puede_planificar()') is null then
    create function public.puede_planificar() returns boolean
    language sql stable security definer set search_path = public as 'select public.es_admin()';
  end if;
end $$;
revoke all on function public.puede_planificar() from public, anon;
grant execute on function public.puede_planificar() to authenticated;

create table if not exists public.operativos (
  id          text primary key,
  titulo      text not null default 'Plan de operativo',
  incidente_id text,                      -- evento del SAT al que pertenece (opcional)
  datos       jsonb not null default '{}'::jsonb,   -- información, capas, fotos y elementos dibujados
  autor       text,
  creado      timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
alter table public.operativos enable row level security;
drop policy if exists "planificadores" on public.operativos;
create policy "planificadores" on public.operativos for all to authenticated
  using (public.puede_planificar()) with check (public.puede_planificar());
grant select, insert, update, delete on public.operativos to authenticated;

create table if not exists public.operativo_enlaces (
  token        text primary key,           -- parte secreta del enlace (24 caracteres al azar)
  operativo_id text not null references public.operativos(id) on delete cascade,
  vence        timestamptz,                -- vacío = no vence
  autor        text,
  creado       timestamptz not null default now()
);
create index if not exists operativo_enlaces_op on public.operativo_enlaces(operativo_id);
alter table public.operativo_enlaces enable row level security;
drop policy if exists "planificadores" on public.operativo_enlaces;
create policy "planificadores" on public.operativo_enlaces for all to authenticated
  using (public.puede_planificar()) with check (public.puede_planificar());
grant select, insert, update, delete on public.operativo_enlaces to authenticated;

-- Lo que ve quien tiene el enlace: el plan (sin el correo de quien lo hizo)
create or replace function public.operativo_compartido(t text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('plan', to_jsonb(o) - 'autor', 'vence', e.vence)
  from public.operativo_enlaces e join public.operativos o on o.id = e.operativo_id
  where e.token = t and length(t) >= 20 and (e.vence is null or e.vence > now());
$$;
revoke all on function public.operativo_compartido(text) from public;
grant execute on function public.operativo_compartido(text) to anon, authenticated;

-- Archivos (ortomosaicos ya preparados en el navegador y fotos reducidas): carpeta <id del plan>/…
insert into storage.buckets (id, name, public, file_size_limit)
values ('operativos', 'operativos', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

drop policy if exists "planificadores operativos" on storage.objects;
create policy "planificadores operativos" on storage.objects for all to authenticated
  using (bucket_id = 'operativos' and public.puede_planificar())
  with check (bucket_id = 'operativos' and public.puede_planificar());

-- sin cuenta: solo los archivos de un plan que tenga un enlace vigente
create or replace function public.operativo_archivo_compartido(ruta text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.operativo_enlaces e
                 where e.operativo_id = split_part(ruta, '/', 1) and (e.vence is null or e.vence > now()));
$$;
revoke all on function public.operativo_archivo_compartido(text) from public;
grant execute on function public.operativo_archivo_compartido(text) to anon, authenticated;

drop policy if exists "enlace operativos" on storage.objects;
create policy "enlace operativos" on storage.objects for select to anon, authenticated
  using (bucket_id = 'operativos' and public.operativo_archivo_compartido(name));
