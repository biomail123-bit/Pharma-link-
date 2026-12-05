-- Pharma Link: file 6 — favorite pharmacies + each pharmacy's own page.
-- Copy all of it into Supabase SQL Editor and press Run. Safe to run more than once.
begin;

create table if not exists public.favorite_pharmacies (
  customer_id  uuid not null references public.profiles(id) on delete cascade,
  pharmacy_id  uuid not null references public.pharmacies(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (customer_id, pharmacy_id)
);
create index if not exists favorite_pharmacies_pharmacy_idx on public.favorite_pharmacies (pharmacy_id);
alter table public.favorite_pharmacies enable row level security;

drop policy if exists fav_own_read on public.favorite_pharmacies;
create policy fav_own_read on public.favorite_pharmacies for select using (customer_id = auth.uid());
drop policy if exists fav_own_insert on public.favorite_pharmacies;
create policy fav_own_insert on public.favorite_pharmacies for insert with check (
  customer_id = auth.uid() and exists (select 1 from public.pharmacies p where p.id = pharmacy_id and p.status = 'active')
);
drop policy if exists fav_own_delete on public.favorite_pharmacies;
create policy fav_own_delete on public.favorite_pharmacies for delete using (customer_id = auth.uid());

-- New Supabase projects do not grant table access automatically.
grant select, insert, delete on public.favorite_pharmacies to authenticated;
grant select, insert, update, delete on public.favorite_pharmacies to service_role;

-- A pharmacy's own catalog for its public page. Public fields only: price, availability, freshness, offer price.
-- Never quantity. Only active pharmacies and approved products.
create or replace function public.get_pharmacy_catalog(
  p_pharmacy uuid,
  p_query text default null,
  p_category integer default null,
  p_limit integer default 60,
  p_offset integer default 0
)
returns table (
  product_id uuid, name_ar text, name_en text, strength text, dosage_form text, pack_size text, image_url text,
  regulatory_class public.regulatory_class, category_id integer, price numeric, offer_price numeric,
  discount_percent numeric, is_available boolean, last_updated_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  with q as (select lower(trim(coalesce(p_query, ''))) as t)
  select p.id, p.name_ar, p.name_en, p.strength, p.dosage_form, p.pack_size, p.image_url, p.regulatory_class, p.category_id,
         i.price,
         case when d.pct is not null then round(i.price * (100 - d.pct) / 100, 2) end,
         d.pct, i.is_available, i.last_updated_at
  from public.pharmacy_inventory i
  join public.pharmacies ph on ph.id = i.pharmacy_id and ph.status = 'active'
  join public.products p on p.id = i.product_id and p.status = 'approved' and p.is_active
  cross join q
  left join lateral (
    select max(pr.discount_percent) as pct from public.promotions pr
     where pr.pharmacy_id = i.pharmacy_id and pr.product_id = p.id and pr.status = 'active'
       and pr.compliance_reviewed and now() between pr.starts_at and pr.ends_at
  ) d on true
  where i.pharmacy_id = p_pharmacy
    and (p_category is null or p.category_id = p_category
         or p.category_id in (select c.id from public.categories c where c.parent_id = p_category))
    and (q.t = '' or p.barcode = q.t or p.search_text like '%' || q.t || '%')
  order by i.is_available desc, (d.pct is not null) desc, p.name_ar
  limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
$$;
grant execute on function public.get_pharmacy_catalog(uuid, text, integer, integer, integer) to anon, authenticated, service_role;
commit;
