-- 🔭 Ubicar a distancia: líneas de visión y puntos de observación guardados en la cuenta de cada persona
-- (se ven igual en el celular y en el computador). Pegue esto en Supabase > SQL Editor > New query y pulse Run.
-- Se puede correr más de una vez.
create table if not exists public.ubicar_distancia (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  tipo        text not null check (tipo in ('linea', 'punto')),   -- linea = una línea marcada; punto = punto de observación (con referencias y calibración)
  id          text not null,
  datos       jsonb not null,
  actualizado timestamptz not null default now(),
  primary key (user_id, tipo, id)
);
alter table public.ubicar_distancia enable row level security;
revoke all on public.ubicar_distancia from anon;
grant select, insert, update, delete on public.ubicar_distancia to authenticated;
-- cada persona ve y cambia solo lo suyo (su balcón es su casa)
drop policy if exists "ver lo mio" on public.ubicar_distancia;
create policy "ver lo mio" on public.ubicar_distancia for select to authenticated using (user_id = auth.uid());
drop policy if exists "crear lo mio" on public.ubicar_distancia;
create policy "crear lo mio" on public.ubicar_distancia for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "cambiar lo mio" on public.ubicar_distancia;
create policy "cambiar lo mio" on public.ubicar_distancia for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "borrar lo mio" on public.ubicar_distancia;
create policy "borrar lo mio" on public.ubicar_distancia for delete to authenticated using (user_id = auth.uid());
