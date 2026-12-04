-- Firma digital en 👤 Mi perfil (para firmar el Reporte de salida con un toque).
-- Pegue esto en Supabase > SQL Editor > New query y pulse Run. Se puede correr más de una vez. Requiere perfiles.sql.
-- La firma se guarda como imagen PNG pequeña dentro del perfil; solo la persona dueña del perfil la ve.
alter table public.perfiles add column if not exists firma text check (firma is null or length(firma) < 400000);
