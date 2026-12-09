-- Calendario: todo el equipo con sesión puede crear y editar, y actividades Internas / Externas.
-- Requiere calendario-personas.sql. Pegue todo en Supabase > SQL Editor > New query y pulse Run. Se puede correr más de una vez.

-- 1. (Reemplazado por permisos.sql: ahora quién crea y edita actividades se escoge en la página 🔑 Permisos,
--    tabla public.calendario_editores. No vuelva a abrirlo a todas las cuentas aquí.)

-- 2. Interna (solo el equipo con sesión la ve) o Externa (la ve cualquiera con el enlace)
alter table public.actividades add column if not exists interna boolean not null default false;
grant select (interna) on public.actividades to anon;
update public.actividades set interna = true where detalles->>'interna' = 'true';   -- las marcadas antes de correr este archivo
drop policy if exists "publico ve servicios y eventos" on public.actividades;
create policy "publico ve servicios y eventos" on public.actividades for select to anon
  using (coalesce(tipo, '') not in ('reunion', 'salida') and not interna);
