-- Migrasi 02: Study Notes. Jalankan di Supabase SQL Editor setelah migrasi 01. Aman dijalankan ulang.

create table if not exists public.notes (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  course     text not null default 'Umum',
  title      text not null,
  body       text not null default '',
  task_id    bigint references public.tasks(id) on delete set null,
  file_path  text,
  file_name  text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists notes_user_idx on public.notes(user_id, updated_at desc);

revoke all on public.notes from anon, authenticated;
grant select, delete on public.notes to authenticated;
grant insert (course, title, body, task_id, file_path, file_name) on public.notes to authenticated;
grant update (course, title, body, task_id, file_path, file_name, updated_at) on public.notes to authenticated;
alter table public.notes enable row level security;
drop policy if exists "notes_own" on public.notes;
create policy "notes_own" on public.notes for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Bucket PRIVAT untuk lampiran (gambar/PDF, maks 10 MB); hanya pemilik yang bisa akses folder sendiri.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('notes', 'notes', false, 10485760, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "notes_files_select" on storage.objects;
create policy "notes_files_select" on storage.objects for select to authenticated
  using (bucket_id = 'notes' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "notes_files_insert" on storage.objects;
create policy "notes_files_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'notes' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "notes_files_delete" on storage.objects;
create policy "notes_files_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'notes' and (storage.foldername(name))[1] = (select auth.uid())::text);
