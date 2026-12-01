-- SAT Tolima: el historial de alertas lo ven solo los administradores (tabla public.admins, función es_admin()).
-- Requiere alertas.sql, sms.sql y ubicaciones.sql. Pegue esto en Supabase > SQL Editor > New query y pulse "Run".

drop policy if exists "equipo lee alertas enviadas" on public.alertas_enviadas;
drop policy if exists "admins leen alertas enviadas" on public.alertas_enviadas;
create policy "admins leen alertas enviadas" on public.alertas_enviadas for select to authenticated using (public.es_admin());
grant select on public.alertas_enviadas to authenticated;

drop policy if exists "equipo lee envios sms" on public.sms_envios;
drop policy if exists "admins leen envios sms" on public.sms_envios;
create policy "admins leen envios sms" on public.sms_envios for select to authenticated using (public.es_admin());
