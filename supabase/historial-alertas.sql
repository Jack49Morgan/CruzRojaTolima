-- SAT Tolima: el historial de alertas lo ven solo los administradores (tabla public.admins, función es_admin()).
-- Requiere alertas.sql y ubicaciones.sql (la parte de SMS se aplica sola si ya corrió sms.sql). Pegue esto en Supabase > SQL Editor > New query y pulse "Run".

drop policy if exists "equipo lee alertas enviadas" on public.alertas_enviadas;
drop policy if exists "admins leen alertas enviadas" on public.alertas_enviadas;
create policy "admins leen alertas enviadas" on public.alertas_enviadas for select to authenticated using (public.es_admin());
grant select on public.alertas_enviadas to authenticated;

-- Envíos de SMS: solo si ya se corrió sms.sql (si no, esta parte se omite sin error).
do $$ begin
  if to_regclass('public.sms_envios') is not null then
    execute 'drop policy if exists "equipo lee envios sms" on public.sms_envios';
    execute 'drop policy if exists "admins leen envios sms" on public.sms_envios';
    execute 'create policy "admins leen envios sms" on public.sms_envios for select to authenticated using (public.es_admin())';
  end if;
end $$;
