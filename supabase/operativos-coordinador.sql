-- SAT Tolima: Planificación de operativo · ENLACE "PARA EL COORDINADOR".
-- Requiere operativos.sql y operativos-campo.sql. Pegue todo en Supabase > SQL Editor > New query y pulse "Run". Se puede correr más de una vez.
--
-- Un enlace marcado "para el coordinador" hace todo lo del enlace con aportes de campo y, además, deja escribir
-- actualizaciones (texto, estado y cifras de afectados) en los eventos vinculados a ese plan, sin cuenta.
-- Solo en los eventos del plan; máximo 60 actualizaciones por enlace por hora; texto de 2.000 caracteres.

alter table public.operativo_enlaces add column if not exists coordinador boolean not null default false;

-- lo que ve quien tiene el enlace: también si es el enlace del coordinador
create or replace function public.operativo_compartido(t text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('plan', to_jsonb(o) - 'autor', 'vence', e.vence, 'aportes', e.aportes or e.coordinador, 'coordinador', e.coordinador)
  from public.operativo_enlaces e join public.operativos o on o.id = e.operativo_id
  where e.token = t and length(t) >= 20 and (e.vence is null or e.vence > now());
$$;
revoke all on function public.operativo_compartido(text) from public;
grant execute on function public.operativo_compartido(text) to anon, authenticated;

-- el enlace del coordinador también acepta aportes de campo
create or replace function public.operativo_enlace_coordinador() returns trigger language plpgsql as $$
begin if new.coordinador then new.aportes := true; end if; return new; end $$;
drop trigger if exists operativo_enlace_coordinador on public.operativo_enlaces;
create trigger operativo_enlace_coordinador before insert or update on public.operativo_enlaces
  for each row execute function public.operativo_enlace_coordinador();

-- escribir una actualización en un evento vinculado al plan del enlace
create or replace function public.operativo_evento_actualizar(t text, p_incidente text, p_texto text, p_autor text default null,
  p_estado text default null, p_afectados jsonb default null) returns text
language plpgsql volatile security definer set search_path = public as $$
declare op public.operativos; nid text; af jsonb;
begin
  select o.* into op from public.operativo_enlaces e join public.operativos o on o.id = e.operativo_id
   where e.token = t and length(t) >= 20 and e.coordinador and (e.vence is null or e.vence > now());
  if op.id is null then raise exception 'Este enlace no es el del coordinador o ya venció.'; end if;
  if not (p_incidente = op.incidente_id or coalesce(op.datos->'eventos_ids', '[]'::jsonb) ? p_incidente)
    then raise exception 'Ese evento no está vinculado a este plan.'; end if;
  if p_estado is not null and p_estado not in ('activo', 'controlado', 'cerrado') then raise exception 'Estado no válido.'; end if;
  if coalesce(length(trim(p_texto)), 0) = 0 and p_estado is null and p_afectados is null then raise exception 'Escriba la actualización.'; end if;
  if (select count(*) from public.actualizaciones a where a.incidente_id = p_incidente and a.autor like '%(enlace del coordinador)'
      and a.creado > now() - interval '1 hour') >= 60 then raise exception 'Demasiadas actualizaciones en una hora. Espere un rato.'; end if;
  -- solo cifras enteras de 0 a 1.000.000 en las claves conocidas
  if p_afectados is not null then
    select jsonb_object_agg(k, least(greatest((v #>> '{}')::numeric, 0), 1000000)::int) into af
      from jsonb_each(p_afectados) x(k, v)
     where k in ('fallecidos', 'heridos', 'personas', 'viviendas') and jsonb_typeof(v) = 'number';
  end if;
  nid := 'c' || replace(gen_random_uuid()::text, '-', '');
  insert into public.actualizaciones (id, incidente_id, autor, texto, estado, afectados)
  values (nid, p_incidente, left(coalesce(nullif(trim(p_autor), ''), 'Coordinador'), 60) || ' (enlace del coordinador)',
          left(trim(coalesce(p_texto, '')), 2000), p_estado, af);
  update public.incidentes set actualizado = now(), estado = coalesce(p_estado, estado),
         afectados = case when af is null then afectados else coalesce(afectados, '{}'::jsonb) || af end
   where id = p_incidente;
  return nid;
end $$;
revoke all on function public.operativo_evento_actualizar(text, text, text, text, text, jsonb) from public;
grant execute on function public.operativo_evento_actualizar(text, text, text, text, text, jsonb) to anon, authenticated;
