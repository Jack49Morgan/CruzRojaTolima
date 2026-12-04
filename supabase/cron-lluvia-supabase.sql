-- SAT Tolima: revisar la lluvia cada 10 minutos dentro de Supabase (función "alertas-lluvia").
-- Reemplaza a cron-lluvia.sql: ya no necesita el token de GitHub. La acción de GitHub queda solo de respaldo.
-- Antes: crear la función alertas-lluvia (pasos en supabase/LEEME.md) con "Verify JWT" apagado.
-- Pegue todo este archivo en Supabase > SQL Editor > New query y pulse "Run". Se puede correr más de una vez.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- quitar la tarea anterior que le pedía a GitHub correr la acción (y su token)
select cron.unschedule(jobid) from cron.job where jobname in ('alertas-lluvia', 'alertas-lluvia-supabase');
delete from vault.secrets where name = 'github_alertas_token';

select cron.schedule('alertas-lluvia-supabase', '*/10 * * * *', $$
  select net.http_post(
    url := 'https://hxwntvubhxahzsfhxgav.supabase.co/functions/v1/alertas-lluvia',
    headers := '{"Content-Type":"application/json","apikey":"sb_publishable_2pHCd189amDjitNxYtalsw_1bnILR_Y"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 150000);
$$);

-- Para revisar (unos 15 minutos después): status_code debe decir 200 y content empieza con {"ok":true
-- select created, status_code, left(content::text, 200) from net._http_response order by created desc limit 5;
