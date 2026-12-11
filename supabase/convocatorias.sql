-- SAT Tolima: página 📰 Convocatorias (convocatorias.html). Por ahora SOLO Jack la puede abrir.
-- Guarda las fuentes (páginas, RSS, SECOP…) y las palabras clave que se editan en la página.
-- La Action "Actualizar convocatorias" (cada 3 horas) las lee y escribe data/convocatorias.json.
-- Pegue todo este archivo en Supabase > SQL Editor > New query y pulse "Run". Se puede correr más de una vez.

-- 0. Quién puede abrir la página y editar fuentes/palabras: el administrador principal (el de 🔑 Permisos)
--    o, si permisos.sql no se ha corrido, el administrador del tablero que no es la cuenta de docencia.
create table if not exists public.convocatorias_acceso (
  user_id uuid primary key references auth.users(id) on delete cascade,
  creado  timestamptz not null default now()
);
alter table public.convocatorias_acceso enable row level security;
revoke all on public.convocatorias_acceso from anon, authenticated;
do $$ begin
  if to_regclass('public.permisos_admin') is not null then
    insert into public.convocatorias_acceso (user_id) select user_id from public.permisos_admin on conflict do nothing;
  else
    insert into public.convocatorias_acceso (user_id)
      select a.user_id from public.admins a join auth.users u on u.id = a.user_id
      where u.email not ilike 'docenciatolima@%'
    on conflict do nothing;
  end if;
end $$;
-- Dar acceso a otra persona más adelante (con el correo con que inicia sesión en el tablero):
--   insert into public.convocatorias_acceso (user_id) select id from auth.users where email = 'correo@ejemplo.com' on conflict do nothing;

create or replace function public.puede_convocatorias() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.convocatorias_acceso where user_id = auth.uid());
$$;
revoke all on function public.puede_convocatorias() from public, anon;
grant execute on function public.puede_convocatorias() to authenticated;

-- 1. Fuentes. tipo: secop (datos.gov.co), rss (cualquier RSS/Atom), pagina (enlaces de una página web),
--    gnews (Google Noticias: "filtro" + cada palabra clave). filtro: en "pagina", texto que debe tener la dirección del enlace.
create table if not exists public.convocatorias_fuentes (
  id         uuid primary key default gen_random_uuid(),
  nombre     text not null,
  tipo       text not null check (tipo in ('secop', 'rss', 'pagina', 'gnews')),
  url        text not null,
  filtro     text not null default '',
  activo     boolean not null default true,
  creado     timestamptz not null default now(),
  creado_por uuid default auth.uid(),
  unique (tipo, url)
);
-- 2. Palabras clave (la página las busca sin importar tildes, mayúsculas ni plurales).
create table if not exists public.convocatorias_palabras (
  id         uuid primary key default gen_random_uuid(),
  palabra    text not null unique,
  activo     boolean not null default true,
  creado     timestamptz not null default now(),
  creado_por uuid default auth.uid()
);
alter table public.convocatorias_fuentes  enable row level security;
alter table public.convocatorias_palabras enable row level security;
-- La lista de fuentes y palabras no es reservada: la Action la lee con la llave pública.
-- Solo quien tiene acceso (convocatorias_acceso) agrega, cambia o borra.
grant select on public.convocatorias_fuentes, public.convocatorias_palabras to anon, authenticated;
grant insert, update, delete on public.convocatorias_fuentes, public.convocatorias_palabras to authenticated;
drop policy if exists "todos leen" on public.convocatorias_fuentes;
drop policy if exists "todos leen" on public.convocatorias_palabras;
drop policy if exists "acceso edita" on public.convocatorias_fuentes;
drop policy if exists "acceso edita" on public.convocatorias_palabras;
create policy "todos leen" on public.convocatorias_fuentes  for select to anon, authenticated using (true);
create policy "todos leen" on public.convocatorias_palabras for select to anon, authenticated using (true);
create policy "acceso edita" on public.convocatorias_fuentes  for all to authenticated
  using (public.puede_convocatorias()) with check (public.puede_convocatorias());
create policy "acceso edita" on public.convocatorias_palabras for all to authenticated
  using (public.puede_convocatorias()) with check (public.puede_convocatorias());

-- 3. Fuentes y palabras iniciales (solo se agregan si no existen; borrarlas en la página no las hace volver
--    mientras no se corra este archivo otra vez).
insert into public.convocatorias_palabras (palabra) values
  ('Gestión del Riesgo de Desastres'), ('Sistema de Alerta Temprana'), ('Resiliencia'),
  ('Conocimiento del riesgo'), ('Reducción del riesgo')
on conflict do nothing;
insert into public.convocatorias_fuentes (nombre, tipo, url, filtro) values
  ('SECOP II · procesos de contratación', 'secop', 'https://www.datos.gov.co/resource/p6dx-8zbt.json', ''),
  ('Minciencias · convocatorias', 'pagina', 'https://minciencias.gov.co/convocatorias/todas', ''),
  ('Minciencias · noticias', 'rss', 'https://minciencias.gov.co/rss.xml', ''),
  ('Mineducación · comunicados', 'pagina', 'https://www.mineducacion.gov.co/portal/salaprensa/Comunicados/', 'Comunicados/'),
  ('UNGRD · noticias', 'pagina', 'https://portal.gestiondelriesgo.gov.co/Paginas/Noticias.aspx', '/Paginas/Noticias/'),
  ('APC Colombia (cooperación)', 'rss', 'https://www.apccolombia.gov.co/rss.xml', ''),
  ('Minambiente', 'rss', 'https://www.minambiente.gov.co/feed/', ''),
  ('Sistema General de Regalías', 'pagina', 'https://www.sgr.gov.co/', 'onvocatoria'),
  ('Google Noticias (convocatoria + palabra clave)', 'gnews', 'https://news.google.com/rss/search', 'convocatoria')
on conflict do nothing;
