-- Migrasi 06: Keuangan (transaksi & anggaran). Jalankan setelah migrasi 01-05. Aman dijalankan ulang.
create table if not exists public.transactions (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type       text not null check (type in ('income', 'expense')),
  category   text not null check (length(category) between 1 and 60),
  amount     bigint not null check (amount > 0 and amount <= 1000000000000),
  note       text check (length(note) <= 300),
  method     text check (length(method) <= 40),
  tx_date    date not null default current_date,
  created_at timestamptz not null default now()
);
create index if not exists transactions_user_idx on public.transactions(user_id, tx_date desc);

create table if not exists public.budgets (
  id       bigint generated always as identity primary key,
  user_id  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  category text not null check (length(category) between 1 and 60),
  amount   bigint not null check (amount > 0 and amount <= 1000000000000),
  unique (user_id, category)
);

revoke all on public.transactions, public.budgets from anon, authenticated;
grant select, delete on public.transactions to authenticated;
grant insert (type, category, amount, note, method, tx_date) on public.transactions to authenticated;
grant select, delete on public.budgets to authenticated;
grant insert (category, amount) on public.budgets to authenticated;
grant update (amount) on public.budgets to authenticated;

alter table public.transactions enable row level security;
alter table public.budgets enable row level security;
drop policy if exists "transactions_own" on public.transactions;
create policy "transactions_own" on public.transactions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "budgets_own" on public.budgets;
create policy "budgets_own" on public.budgets for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
