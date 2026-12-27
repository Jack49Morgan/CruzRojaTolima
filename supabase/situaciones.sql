-- 🇨🇴 Situación Colombia: las situaciones y notas que cada persona guarda en su cuenta (situacion.html).
-- Pegue esto en Supabase > SQL Editor > New query y pulse Run. Se puede correr más de una vez.
-- Sin este archivo la página funciona igual, pero guarda solo en el navegador.
create table if not exists public.situaciones (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id          text not null,
  datos       jsonb not null,          -- titulo, dep y mun (códigos DANE), desde, hasta, notas
  actualizado timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.situaciones enable row level security;
revoke all on public.situaciones from anon;
grant select, insert, update, delete on public.situaciones to authenticated;
-- cada persona ve y cambia solo lo suyo
drop policy if exists "lo mio" on public.situaciones;
create policy "lo mio" on public.situaciones for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
