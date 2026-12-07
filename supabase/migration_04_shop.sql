-- Migrasi 04: Reward Shop (koin, tema, bingkai avatar). Jalankan setelah migrasi 01-03. Aman dijalankan ulang.
-- Koin = floor(XP / 5) dikurangi total belanja. Harga & kepemilikan DIVERIFIKASI di server.

alter table public.profiles
  add column if not exists active_theme text not null default 'default',
  add column if not exists active_frame text not null default 'default';

create table if not exists public.purchases (
  user_id    uuid not null references auth.users(id) on delete cascade,
  item_id    text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, item_id)
);
revoke all on public.purchases from anon, authenticated;
grant select on public.purchases to authenticated;
alter table public.purchases enable row level security;
drop policy if exists "purchases_select_own" on public.purchases;
create policy "purchases_select_own" on public.purchases for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.shop_price(item text) returns integer
language sql immutable as $$
  select case item
    when 'theme_forest'  then 60
    when 'theme_crimson' then 60
    when 'theme_gold'    then 120
    when 'frame_gold'    then 80
    when 'frame_neon'    then 100
    else null end
$$;

create or replace function public.buy_item(p_item text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); price integer := public.shop_price(p_item); balance integer;
begin
  if uid is null then raise exception 'Belum login.' using errcode = '28000'; end if;
  if price is null then raise exception 'Item tidak ditemukan.'; end if;
  select floor(xp / 5.0)::integer - coalesce((select sum(public.shop_price(item_id)) from purchases where user_id = uid), 0)
    into balance from profiles where id = uid for update;
  if balance < price then raise exception 'Koin tidak cukup (butuh %, punya %).', price, greatest(balance, 0); end if;
  begin
    insert into purchases (user_id, item_id) values (uid, p_item);
  exception when unique_violation then raise exception 'Item sudah dimiliki.'; end;
  return jsonb_build_object('balance', balance - price);
end $$;

create or replace function public.equip_item(p_slot text, p_item text)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Belum login.' using errcode = '28000'; end if;
  if p_slot not in ('theme', 'frame') then raise exception 'Slot tidak valid.'; end if;
  if p_item <> 'default' then
    if left(p_item, length(p_slot) + 1) <> p_slot || '_' then raise exception 'Item tidak cocok dengan slot.'; end if;
    if not exists (select 1 from purchases where user_id = uid and item_id = p_item) then raise exception 'Item belum dimiliki.'; end if;
  end if;
  if p_slot = 'theme' then update profiles set active_theme = p_item where id = uid;
  else update profiles set active_frame = p_item where id = uid; end if;
end $$;

revoke execute on function public.buy_item(text) from public, anon;
revoke execute on function public.equip_item(text, text) from public, anon;
grant execute on function public.buy_item(text) to authenticated;
grant execute on function public.equip_item(text, text) to authenticated;
