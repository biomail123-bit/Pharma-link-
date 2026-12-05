-- Pharma Link: file 7 — stock upload from Excel, expiry dates, low-stock alerts, sales chart.
-- Copy all of it into Supabase SQL Editor and press Run. Safe to run more than once.
begin;

-- 1. Expiry date and a per-item low-stock level (empty = 5 pieces).
alter table public.pharmacy_inventory add column if not exists expiry_date date;
alter table public.pharmacy_inventory add column if not exists low_stock_at integer;
do $$ begin
  alter table public.pharmacy_inventory add constraint pharmacy_inventory_low_stock_at_check check (low_stock_at is null or low_stock_at >= 0);
exception when duplicate_object then null; end $$;
create index if not exists pharmacy_inventory_expiry_idx on public.pharmacy_inventory (pharmacy_id, expiry_date) where expiry_date is not null;

-- 2. Bulk upload (the app sends up to 1000 rows per call).
--    p_rows: [{"row":2,"barcode":"...","name":"...","unit":"علبة","price":12.5,"quantity":10,"available":true,"expiry":"2027-03-31","low_stock":3}, ...]
--    Matches a product by barcode, otherwise by name (spaces and capitals ignored; only when exactly one product matches).
--    p_create_missing = true adds unknown items to the catalog as "waiting for admin approval" (customers see them after approval).
--    Adds new stock items, updates existing ones (this also counts as "updated today").
create or replace function public.norm_name(t text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select lower(regexp_replace(btrim(coalesce(t, '')), '\s+', ' ', 'g'));
$$;
grant execute on function public.norm_name(text) to anon, authenticated, service_role;
create index if not exists products_norm_name_ar_idx on public.products (public.norm_name(name_ar));
create index if not exists products_norm_name_en_idx on public.products (public.norm_name(name_en));

drop function if exists public.bulk_upsert_inventory(uuid, jsonb, boolean);
-- security definer: row-level security on products blocks the name indexes (thousands of rows -> timeouts).
-- The function checks membership itself and only touches this pharmacy's stock and products it may see.
create or replace function public.bulk_upsert_inventory(p_pharmacy uuid, p_rows jsonb, p_create_missing boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r jsonb; v_row int; v_bar text; v_name text; v_key text; v_pid uuid; v_n int; v_unit text;
  v_price numeric; v_qty integer; v_avail boolean; v_exp date; v_low integer; v_new boolean;
  v_added int := 0; v_updated int := 0; v_created int := 0;
  v_ids uuid[] := '{}'; v_missing jsonb := '[]'; v_invalid jsonb := '[]';
begin
  if not public.is_pharmacy_member(p_pharmacy) then
    raise exception 'غير مصرح' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'الملف فاضي';
  end if;
  if jsonb_array_length(p_rows) > 2000 then
    raise exception 'ابعت 2000 صنف بالكتير في المرة';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    v_row := coalesce((r->>'row')::int, 0);
    v_bar := nullif(regexp_replace(coalesce(r->>'barcode', ''), '\s', '', 'g'), '');
    v_name := nullif(regexp_replace(btrim(coalesce(r->>'name', '')), '\s+', ' ', 'g'), '');
    v_unit := nullif(btrim(coalesce(r->>'unit', '')), '');
    v_key := public.norm_name(v_name);
    begin
      v_price := nullif(r->>'price', '')::numeric;
      v_qty := nullif(r->>'quantity', '')::numeric::integer;
      v_avail := coalesce((r->>'available')::boolean, true);
      v_exp := nullif(r->>'expiry', '')::date;
      v_low := nullif(r->>'low_stock', '')::numeric::integer;
    exception when others then
      v_invalid := v_invalid || jsonb_build_object('row', v_row, 'name', coalesce(v_name, v_bar), 'reason', 'رقم أو تاريخ مكتوب غلط');
      continue;
    end;
    if v_price is null or v_price <= 0 or v_price >= 1000000 then
      v_invalid := v_invalid || jsonb_build_object('row', v_row, 'name', coalesce(v_name, v_bar), 'reason', 'السعر لازم يكون أكبر من صفر');
      continue;
    end if;
    if (v_qty is not null and v_qty < 0) or (v_low is not null and v_low < 0) then
      v_invalid := v_invalid || jsonb_build_object('row', v_row, 'name', coalesce(v_name, v_bar), 'reason', 'الكمية لازم تكون صفر أو أكتر');
      continue;
    end if;

    v_pid := null;
    if v_bar is not null then
      select p.id into v_pid from public.products p
       where p.barcode = v_bar and p.is_active
         and (p.status = 'approved' or p.suggested_by_pharmacy = p_pharmacy)
       order by (p.status = 'approved') desc limit 1;
    end if;
    if v_pid is null and v_key <> '' then
      select count(*), min(p.id::text)::uuid into v_n, v_pid from public.products p
       where p.is_active and (p.status = 'approved' or p.suggested_by_pharmacy = p_pharmacy)
         and (public.norm_name(p.name_ar) = v_key or public.norm_name(p.name_en) = v_key); -- both indexed
      if v_n <> 1 then v_pid := null; end if;
    end if;
    if v_pid is null and p_create_missing and char_length(coalesce(v_name, '')) between 2 and 200 then
      begin
        insert into public.products (name_ar, name_en, pack_size, barcode, status, suggested_by_pharmacy, created_by, is_demo)
        values (v_name, case when v_name ~ '[A-Za-z]' and v_name !~ '[\u0600-\u06FF]' then v_name end, v_unit, v_bar,
                'pending', p_pharmacy, auth.uid(), false)
        returning id into v_pid;
      exception when unique_violation then -- barcode already used by a product this pharmacy can't see
        insert into public.products (name_ar, name_en, pack_size, status, suggested_by_pharmacy, created_by, is_demo)
        values (v_name, case when v_name ~ '[A-Za-z]' and v_name !~ '[\u0600-\u06FF]' then v_name end, v_unit,
                'pending', p_pharmacy, auth.uid(), false)
        returning id into v_pid;
      end;
      v_created := v_created + 1;
    end if;
    if v_pid is null then
      v_missing := v_missing || jsonb_build_object('row', v_row, 'name', v_name, 'barcode', v_bar);
      continue;
    end if;

    insert into public.pharmacy_inventory as i (pharmacy_id, product_id, price, quantity, is_available, expiry_date, low_stock_at)
    values (p_pharmacy, v_pid, v_price, v_qty, v_avail and coalesce(v_qty, 1) > 0, v_exp, v_low)
    on conflict (pharmacy_id, product_id) do update
      set price = excluded.price, quantity = excluded.quantity, is_available = excluded.is_available,
          expiry_date = coalesce(excluded.expiry_date, i.expiry_date), low_stock_at = coalesce(excluded.low_stock_at, i.low_stock_at)
    returning (xmax = 0) into v_new;
    if v_new then v_added := v_added + 1; else v_updated := v_updated + 1; end if;
    v_ids := v_ids || v_pid;
  end loop;

  return jsonb_build_object('added', v_added, 'updated', v_updated, 'created', v_created,
                            'product_ids', to_jsonb(v_ids), 'not_found', v_missing, 'invalid', v_invalid);
end; $$;
revoke all on function public.bulk_upsert_inventory(uuid, jsonb, boolean) from public, anon;
grant execute on function public.bulk_upsert_inventory(uuid, jsonb, boolean) to authenticated, service_role;

-- After a full-stock upload: everything that was not in the file becomes unavailable.
create or replace function public.hide_inventory_except(p_pharmacy uuid, p_keep uuid[])
returns integer language plpgsql security invoker set search_path = '' as $$
declare v_n integer;
begin
  if not public.is_pharmacy_member(p_pharmacy) then
    raise exception 'غير مصرح' using errcode = '42501';
  end if;
  if coalesce(array_length(p_keep, 1), 0) = 0 then return 0; end if;
  update public.pharmacy_inventory set is_available = false
   where pharmacy_id = p_pharmacy and is_available and not (product_id = any(p_keep));
  get diagnostics v_n = row_count;
  return v_n;
end; $$;
revoke all on function public.hide_inventory_except(uuid, uuid[]) from public, anon;
grant execute on function public.hide_inventory_except(uuid, uuid[]) to authenticated, service_role;

-- 3. Daily sales for the pharmacy dashboard chart (delivered orders, Cairo days).
create or replace function public.pharmacy_daily_sales(p_pharmacy uuid, p_days integer default 14)
returns table (day date, orders integer, revenue numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.is_pharmacy_member(p_pharmacy) or public.is_admin()) then
    raise exception 'غير مصرح' using errcode = '42501';
  end if;
  return query
  with d as (
    select generate_series((now() at time zone 'Africa/Cairo')::date - (least(greatest(p_days, 1), 90) - 1),
                           (now() at time zone 'Africa/Cairo')::date, interval '1 day')::date as day
  )
  select d.day, count(o.id)::int, coalesce(sum(coalesce(o.total_confirmed, o.total_estimated)), 0)
  from d left join public.orders o
    on o.pharmacy_id = p_pharmacy and o.status = 'delivered'
   and (o.created_at at time zone 'Africa/Cairo')::date = d.day
  group by d.day order by d.day;
end; $$;
revoke all on function public.pharmacy_daily_sales(uuid, integer) from public, anon;
grant execute on function public.pharmacy_daily_sales(uuid, integer) to authenticated, service_role;
commit;
