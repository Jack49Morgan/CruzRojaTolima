-- SAT Tolima: enlaces para compartir un modelo 3D y la medida de volumen.
-- Requiere haber corrido antes modelos3d.sql. Pegue todo en Supabase > SQL Editor > New query y pulse "Run".
--
-- Quien abre un enlace compartido (sin cuenta) ve el modelo y sus marcas en SOLO LECTURA: no puede
-- guardar notas ni medidas, ni cambiar nada. Solo las cuentas del equipo editan.

-- datos extra de una marca (para el volumen: base, relleno, hundimiento, cobertura)
alter table public.modelo3d_notas add column if not exists datos jsonb;

create table if not exists public.modelo3d_enlaces (
  token     text primary key,          -- parte secreta del enlace (24 caracteres al azar)
  modelo_id text not null references public.modelos3d(id) on delete cascade,
  vence     timestamptz,               -- vacío = no vence
  autor     text,
  creado    timestamptz not null default now()
);
create index if not exists modelo3d_enlaces_modelo on public.modelo3d_enlaces(modelo_id);
alter table public.modelo3d_enlaces enable row level security;
drop policy if exists "equipo" on public.modelo3d_enlaces;
create policy "equipo" on public.modelo3d_enlaces for all to authenticated using (true) with check (true);
grant select, insert, update, delete on public.modelo3d_enlaces to authenticated;

-- Lo que ve quien tiene el enlace: el modelo, sus marcas y el nombre del evento (sin correos del equipo)
create or replace function public.modelo3d_compartido(t text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'modelo', to_jsonb(m) - 'autor',
    'vence', e.vence,
    'evento', json_build_object('titulo', i.datos->>'titulo', 'municipio', i.datos->>'municipio'),
    'notas', coalesce((select json_agg(json_build_object('id', n.id, 'tipo', n.tipo, 'puntos', n.puntos, 'texto', n.texto,
                 'color', n.color, 'valor', n.valor, 'datos', n.datos, 'creado', n.creado) order by n.creado)
               from public.modelo3d_notas n where n.modelo_id = m.id), '[]'::json))
  from public.modelo3d_enlaces e
  join public.modelos3d m on m.id = e.modelo_id
  join public.incidentes i on i.id = m.incidente_id
  where e.token = t and length(t) >= 20 and (e.vence is null or e.vence > now());
$$;
revoke all on function public.modelo3d_compartido(text) from public;
grant execute on function public.modelo3d_compartido(text) to anon, authenticated;

-- El archivo del modelo se puede descargar sin cuenta solo mientras tenga un enlace vigente
create or replace function public.modelo3d_archivo_compartido(ruta text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.modelos3d m join public.modelo3d_enlaces e on e.modelo_id = m.id
                 where m.ruta = modelo3d_archivo_compartido.ruta and (e.vence is null or e.vence > now()));
$$;
revoke all on function public.modelo3d_archivo_compartido(text) from public;
grant execute on function public.modelo3d_archivo_compartido(text) to anon;

drop policy if exists "enlace modelos3d" on storage.objects;
create policy "enlace modelos3d" on storage.objects for select to anon
  using (bucket_id = 'modelos3d' and public.modelo3d_archivo_compartido(name));
