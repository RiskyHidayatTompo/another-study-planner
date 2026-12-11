-- Migrasi 07: Saving Goals & Recurring Transactions. Jalankan setelah migrasi 01-06. Aman dijalankan ulang.
create table if not exists public.savings_goals (
  id            bigint generated always as identity primary key,
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name          text not null check (length(name) between 1 and 80),
  target_amount bigint not null check (target_amount > 0 and target_amount <= 1000000000000),
  saved_amount  bigint not null default 0 check (saved_amount >= 0 and saved_amount <= 1000000000000),
  target_date   date,
  created_at    timestamptz not null default now()
);
create table if not exists public.recurring_transactions (
  id        bigint generated always as identity primary key,
  user_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type      text not null check (type in ('income', 'expense')),
  category  text not null check (length(category) between 1 and 60),
  amount    bigint not null check (amount > 0 and amount <= 1000000000000),
  note      text check (length(note) <= 200),
  method    text check (length(method) <= 40),
  frequency text not null check (frequency in ('weekly', 'monthly')),
  next_date date not null,
  created_at timestamptz not null default now()
);
revoke all on public.savings_goals, public.recurring_transactions from anon, authenticated;
grant select, delete on public.savings_goals, public.recurring_transactions to authenticated;
grant insert (name, target_amount, saved_amount, target_date) on public.savings_goals to authenticated;
grant update (saved_amount) on public.savings_goals to authenticated;
grant insert (type, category, amount, note, method, frequency, next_date) on public.recurring_transactions to authenticated;
alter table public.savings_goals enable row level security;
alter table public.recurring_transactions enable row level security;
drop policy if exists "goals_own" on public.savings_goals;
create policy "goals_own" on public.savings_goals for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "recurring_own" on public.recurring_transactions;
create policy "recurring_own" on public.recurring_transactions for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Buat transaksi otomatis untuk semua jadwal yang sudah jatuh tempo (termasuk periode yang terlewat, maks 36), lalu majukan tanggalnya.
create or replace function public.process_recurring() returns integer
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); r record; nd date; n integer := 0; guard integer;
begin
  if uid is null then raise exception 'Belum login.' using errcode = '28000'; end if;
  for r in select * from recurring_transactions where user_id = uid and next_date <= current_date for update loop
    nd := r.next_date; guard := 0;
    while nd <= current_date and guard < 36 loop
      insert into transactions (user_id, type, category, amount, note, method, tx_date)
      values (uid, r.type, r.category, r.amount, left(coalesce(r.note, r.category) || ' (otomatis)', 300), r.method, nd);
      n := n + 1; guard := guard + 1;
      nd := case r.frequency when 'weekly' then nd + 7 else (nd + interval '1 month')::date end;
    end loop;
    update recurring_transactions set next_date = nd where id = r.id;
  end loop;
  return n;
end $$;
revoke execute on function public.process_recurring() from public, anon;
grant execute on function public.process_recurring() to authenticated;
