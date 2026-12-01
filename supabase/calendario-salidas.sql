-- Calendario: salidas y reporte de salida a misión. Requiere calendario.sql.
-- Pegue esto en Supabase > SQL Editor > New query y pulse Run. Se puede correr más de una vez.
alter table public.actividades add column if not exists tipo text;      -- null = actividad, 'salida', …
alter table public.actividades add column if not exists reporte jsonb;  -- formulario GR-DSN-FO(003) guardado
-- El reporte tiene documentos y RH del personal: el público no lo ve, solo el equipo con sesión.
revoke select on public.actividades from anon;
grant select (id, titulo, fecha, hora_inicio, hora_salida, lugar, descripcion, roles, voluntarios, foto, autor, creado, actualizado, tipo)
  on public.actividades to anon;
