-- 🔗 Pegar enlace (Monitoreo de incendios): public bucket for photos copied from posts and news (credited on the page
-- with the source and a link to the original). Only the Edge Function "enlace-publicacion" (service role) writes here.
insert into storage.buckets (id, name, public, file_size_limit)
values ('enlaces', 'enlaces', true, 8388608)
on conflict (id) do update set public = true, file_size_limit = 8388608;

-- 🗑️ Borrar: signed-in team accounts may delete the copied photos when they delete a pasted post
drop policy if exists "enlaces borrar equipo" on storage.objects;
create policy "enlaces borrar equipo" on storage.objects for delete to authenticated using (bucket_id = 'enlaces');
drop policy if exists "enlaces ver equipo" on storage.objects;
create policy "enlaces ver equipo" on storage.objects for select to authenticated using (bucket_id = 'enlaces');
