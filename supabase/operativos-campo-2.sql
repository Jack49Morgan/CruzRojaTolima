-- Planificación de operativo · aportes de campo, 2ª parte (2026-12-11)
--  * nuevo tipo de aporte: 'lesionado' (persona(s) lesionada(s), con cuántas en la nota)
--  * waypoint con color y emoji (columna estilo = "color|emoji", opciones limitadas en la página)
-- Correr DESPUÉS de operativos-campo.sql (y de operativos-coordinador.sql). Se puede correr más de una vez.

alter table public.operativo_aportes drop constraint if exists operativo_aportes_tipo_check;
alter table public.operativo_aportes add constraint operativo_aportes_tipo_check
  check (tipo in ('foto','fallecido','lesionado','dano_parcial','dano_total','ubicacion','waypoint'));

alter table public.operativo_aportes add column if not exists estilo text;
alter table public.operativo_aportes drop constraint if exists operativo_aportes_estilo_check;
alter table public.operativo_aportes add constraint operativo_aportes_estilo_check check (length(estilo) <= 40);

-- la versión anterior (sin p_estilo) se quita para que no haya dos funciones con el mismo nombre
drop function if exists public.operativo_aportar(text, text, double precision, double precision, real, real, text, text, text, text);

create or replace function public.operativo_aportar(t text, p_tipo text, p_lat double precision, p_lon double precision,
  p_precision real default null, p_rumbo real default null, p_nota text default null, p_autor text default null,
  p_foto text default null, p_dispositivo text default null, p_estilo text default null) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare op text; nid uuid;
begin
  select e.operativo_id into op from public.operativo_enlaces e
   where e.token = t and length(t) >= 20 and e.aportes and (e.vence is null or e.vence > now());
  if op is null then raise exception 'Este enlace no acepta aportes de campo.'; end if;
  if p_dispositivo is null or length(p_dispositivo) < 8 then raise exception 'Falta el identificador del celular.'; end if;
  if p_foto is not null and (p_foto not like op || '/campo/%' or p_foto like '%..%') then raise exception 'Ruta de foto no válida.'; end if;
  if p_tipo = 'ubicacion' then
    insert into public.operativo_aportes as a (operativo_id, token, tipo, lat, lon, precision_m, autor, dispositivo)
    values (op, t, 'ubicacion', p_lat, p_lon, p_precision, left(p_autor, 60), p_dispositivo)
    on conflict (operativo_id, dispositivo) where tipo = 'ubicacion'
    do update set lat = excluded.lat, lon = excluded.lon, precision_m = excluded.precision_m, autor = excluded.autor, actualizado = now()
    returning a.id into nid;
    return nid;
  end if;
  if (select count(*) from public.operativo_aportes where dispositivo = p_dispositivo and tipo <> 'ubicacion' and creado > now() - interval '1 hour') >= 30
    then raise exception 'Demasiados aportes desde este celular. Espere un rato.'; end if;
  if (select count(*) from public.operativo_aportes where token = t and tipo <> 'ubicacion' and creado > now() - interval '1 day') >= 1000
    then raise exception 'Este enlace llegó al límite de aportes del día.'; end if;
  insert into public.operativo_aportes (operativo_id, token, tipo, lat, lon, precision_m, rumbo, nota, autor, foto, dispositivo, estilo)
  values (op, t, p_tipo, p_lat, p_lon, p_precision, p_rumbo, left(p_nota, 300), left(p_autor, 60), p_foto, p_dispositivo,
          case when p_tipo = 'waypoint' then left(p_estilo, 40) end)
  returning id into nid;
  return nid;
end $$;
revoke all on function public.operativo_aportar(text, text, double precision, double precision, real, real, text, text, text, text, text) from public;
grant execute on function public.operativo_aportar(text, text, double precision, double precision, real, real, text, text, text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
