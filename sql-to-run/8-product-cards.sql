-- Pharma Link: file 8 — new product cards (discount, rating, lowest price).
-- Copy all of it into Supabase SQL Editor and press Run. Safe to run more than once.
begin;
-- For each product: lowest price after an approved discount (and before it), the biggest discount,
-- whether that discount is a paid (sponsored) offer, and the rating from customers' order reviews.
-- Discounts never apply to prescription items.
create or replace function public.product_card_extras(p_products uuid[], p_area integer default null)
returns table (product_id uuid, best_price numeric, list_price numeric, discount_percent numeric, is_sponsored boolean,
               rating_avg numeric, rating_count integer)
language sql stable security definer set search_path = '' as $$
  with inv as (
    select i.product_id, i.price,
           case when p.regulatory_class in ('prescription', 'controlled') then null else d.pct end as pct,
           case when p.regulatory_class in ('prescription', 'controlled') then false else coalesce(d.sponsored, false) end as sponsored
    from public.pharmacy_inventory i
    join public.products p on p.id = i.product_id
    join public.pharmacies ph on ph.id = i.pharmacy_id and ph.status = 'active'
      and (p_area is null or ph.area_id = p_area
           or exists (select 1 from public.pharmacy_service_areas sa where sa.pharmacy_id = ph.id and sa.area_id = p_area))
    left join lateral (
      select max(pr.discount_percent) as pct, bool_or(pr.is_sponsored) as sponsored from public.promotions pr
       where pr.pharmacy_id = i.pharmacy_id and pr.product_id = i.product_id and pr.status = 'active'
         and pr.compliance_reviewed and now() between pr.starts_at and pr.ends_at and pr.discount_percent is not null
    ) d on true
    where i.product_id = any(p_products) and i.is_available
  ),
  best as (
    select distinct on (product_id) product_id,
           round(price * (100 - coalesce(pct, 0)) / 100, 2) as best_price,
           case when pct is not null then price end as list_price, pct, sponsored
    from inv order by product_id, price * (100 - coalesce(pct, 0)) / 100, pct desc nulls last
  ),
  rev as (
    select oi.product_id, round(avg(r.rating)::numeric, 1) as avg, count(distinct r.order_id)::int as n
    from public.order_items oi join public.order_reviews r on r.order_id = oi.order_id
    where oi.product_id = any(p_products)
    group by oi.product_id
  )
  select u.id, b.best_price, b.list_price, b.pct, coalesce(b.sponsored, false), rev.avg, coalesce(rev.n, 0)
  from unnest(p_products) as u(id)
  left join best b on b.product_id = u.id
  left join rev on rev.product_id = u.id;
$$;
grant execute on function public.product_card_extras(uuid[], integer) to anon, authenticated, service_role;
commit;
