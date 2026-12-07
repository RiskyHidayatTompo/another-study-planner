-- Migrasi 01: Focus Mode (Pomodoro), Daily Quest, Study Streak.
-- Jalankan SETELAH schema.sql, di Supabase SQL Editor. Aman dijalankan ulang.

create table if not exists public.study_sessions (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  minutes    integer not null check (minutes between 1 and 180),
  created_at timestamptz not null default now()
);
create index if not exists study_sessions_user_idx on public.study_sessions(user_id, created_at);

create table if not exists public.quest_claims (
  user_id  uuid not null references auth.users(id) on delete cascade,
  quest_id text not null,
  day      date not null,
  primary key (user_id, quest_id, day)
);

revoke all on public.study_sessions, public.quest_claims from anon, authenticated;
grant select on public.study_sessions, public.quest_claims to authenticated;  -- tulis hanya lewat fungsi di bawah
alter table public.study_sessions enable row level security;
alter table public.quest_claims   enable row level security;
drop policy if exists "sessions_select_own" on public.study_sessions;
create policy "sessions_select_own" on public.study_sessions for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "claims_select_own" on public.quest_claims;
create policy "claims_select_own" on public.quest_claims for select to authenticated using (user_id = (select auth.uid()));

-- Selesai sesi fokus: simpan sesi + beri XP (1 XP per menit, maks 120).
create or replace function public.finish_focus(p_minutes integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); gain integer; new_xp integer;
begin
  if uid is null then raise exception 'Belum login.' using errcode = '28000'; end if;
  if p_minutes is null or p_minutes < 1 or p_minutes > 180 then raise exception 'Durasi tidak valid.'; end if;
  gain := least(p_minutes, 120);
  insert into study_sessions (user_id, minutes) values (uid, p_minutes);
  insert into progress (user_id, xp_earned, event) values (uid, gain, 'focus');
  update profiles set xp = xp + gain where id = uid returning xp into new_xp;
  return jsonb_build_object('xp', new_xp, 'gained', gain);
end $$;

-- Klaim misi harian. Syarat DIVERIFIKASI di server (p_tz = Date.getTimezoneOffset() browser).
create or replace function public.claim_quest(p_quest text, p_day date, p_tz integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  d_start timestamptz := (p_day::timestamp at time zone 'UTC') + make_interval(mins => p_tz);
  d_end   timestamptz := d_start + interval '1 day';
  reward integer; ok boolean; new_xp integer;
begin
  if uid is null then raise exception 'Belum login.' using errcode = '28000'; end if;
  if p_day not between (current_date - 1) and (current_date + 1) then raise exception 'Tanggal tidak valid.'; end if;

  if p_quest = 'tasks2' then
    reward := 30;
    select count(*) >= 2 into ok from progress
      where user_id = uid and event = 'task_completed' and created_at >= d_start and created_at < d_end;
  elsif p_quest = 'focus30' then
    reward := 30;
    select coalesce(sum(minutes), 0) >= 30 into ok from study_sessions
      where user_id = uid and created_at >= d_start and created_at < d_end;
  elsif p_quest = 'ontime' then
    reward := 40;
    select exists (select 1 from progress p join tasks t on t.id = p.task_id
      where p.user_id = uid and p.event = 'task_completed' and p.created_at >= d_start and p.created_at < d_end
        and t.deadline is not null and t.deadline >= p.created_at) into ok;
  else raise exception 'Misi tidak dikenal.'; end if;

  if not ok then raise exception 'Syarat misi belum terpenuhi.'; end if;
  begin
    insert into quest_claims (user_id, quest_id, day) values (uid, p_quest, p_day);
  exception when unique_violation then raise exception 'Hadiah misi ini sudah diklaim.'; end;

  insert into progress (user_id, xp_earned, event) values (uid, reward, 'quest');
  update profiles set xp = xp + reward where id = uid returning xp into new_xp;
  return jsonb_build_object('xp', new_xp, 'gained', reward);
end $$;

revoke execute on function public.finish_focus(integer) from public, anon;
revoke execute on function public.claim_quest(text, date, integer) from public, anon;
grant execute on function public.finish_focus(integer) to authenticated;
grant execute on function public.claim_quest(text, date, integer) to authenticated;
