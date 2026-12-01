-- SAT Tolima: revisar la lluvia cada 10 minutos de verdad.
-- GitHub corre los horarios ("schedule") de sus acciones con muchas horas de atraso, así que Supabase
-- le pide a GitHub que corra la acción "Alertas de lluvia" cada 10 minutos (las corridas pedidas así arrancan de inmediato).
--
-- 1. Reemplace PEGUE_AQUI_EL_TOKEN (abajo) por el token de GitHub (pasos en supabase/LEEME.md).
-- 2. Pegue todo este archivo en Supabase > SQL Editor > New query y pulse "Run". Se puede correr más de una vez.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- el token queda cifrado en el Vault de Supabase, no en el texto de la tarea
delete from vault.secrets where name = 'github_alertas_token';
select vault.create_secret('PEGUE_AQUI_EL_TOKEN', 'github_alertas_token', 'Token de GitHub para correr la acción Alertas de lluvia');

select cron.unschedule(jobid) from cron.job where jobname = 'alertas-lluvia';
select cron.schedule('alertas-lluvia', '*/10 * * * *', $$
  select net.http_post(
    url := 'https://api.github.com/repos/Jack49Morgan/CruzRojaTolima/actions/workflows/alertas-lluvia.yml/dispatches',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'github_alertas_token'),
      'Accept', 'application/vnd.github+json',
      'X-GitHub-Api-Version', '2022-11-28',
      'User-Agent', 'sat-tolima-cron',
      'Content-Type', 'application/json'),
    body := '{"ref":"main"}'::jsonb);
$$);

-- Para revisar (unos minutos después): la columna status_code debe decir 204.
-- select created, status_code, content from net._http_response order by created desc limit 5;
