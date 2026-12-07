-- Migrasi 03: Weekly Study Report. Jalankan setelah migrasi 01 & 02. Aman dijalankan ulang.

alter table public.study_sessions add column if not exists course text;
alter table public.profiles add column if not exists weekly_target_minutes integer not null default 300
  check (weekly_target_minutes between 30 and 6000);
grant update (weekly_target_minutes) on public.profiles to authenticated;

-- finish_focus sekarang menerima mata kuliah (opsional)
drop function if exists public.finish_focus(integer);
create or replace function public.finish_focus(p_minutes integer, p_course text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); gain integer; new_xp integer;
begin
  if uid is null then raise exception 'Belum login.' using errcode = '28000'; end if;
  if p_minutes is null or p_minutes < 1 or p_minutes > 180 then raise exception 'Durasi tidak valid.'; end if;
  gain := least(p_minutes, 120);
  insert into study_sessions (user_id, minutes, course) values (uid, p_minutes, nullif(left(trim(p_course), 80), ''));
  insert into progress (user_id, xp_earned, event) values (uid, gain, 'focus');
  update profiles set xp = xp + gain where id = uid returning xp into new_xp;
  return jsonb_build_object('xp', new_xp, 'gained', gain);
end $$;
revoke execute on function public.finish_focus(integer, text) from public, anon;
grant execute on function public.finish_focus(integer, text) to authenticated;
