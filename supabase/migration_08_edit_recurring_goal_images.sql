-- Migrasi 08: edit transaksi berulang + gambar penyemangat untuk target tabungan. Jalankan setelah migrasi 07. Aman dijalankan ulang.
grant update (type, category, amount, note, method, frequency, next_date) on public.recurring_transactions to authenticated;

alter table public.savings_goals add column if not exists image_url text check (length(image_url) <= 500);
grant insert (image_url) on public.savings_goals to authenticated;
grant update (image_url) on public.savings_goals to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('goal-images', 'goal-images', true, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "goal_images_select" on storage.objects;
create policy "goal_images_select" on storage.objects for select to authenticated
  using (bucket_id = 'goal-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "goal_images_insert" on storage.objects;
create policy "goal_images_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'goal-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "goal_images_delete" on storage.objects;
create policy "goal_images_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'goal-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
