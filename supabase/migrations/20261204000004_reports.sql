-- Pharma Link: reports for pharmacies and the platform admin.

-- ───────────── Pharmacy report (own pharmacy only) ─────────────
create or replace function public.pharmacy_report(p_pharmacy uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not (public.is_pharmacy_member(p_pharmacy) or public.is_admin()) then
    raise exception 'غير مصرح' using errcode = '42501';
  end if;
  with o as (
    select * from public.orders
    where pharmacy_id = p_pharmacy and created_at >= p_from and created_at < (p_to + 1)
  )
  select jsonb_build_object(
    'total', (select count(*) from o),
    'pending', (select count(*) from o where status = 'pending'),
    'in_progress', (select count(*) from o where status in ('accepted','preparing','ready_for_pickup','out_for_delivery')),
    'completed', (select count(*) from o where status = 'delivered'),
    'rejected', (select count(*) from o where status = 'rejected'),
    'cancelled', (select count(*) from o where status = 'cancelled'),
    'pickup', (select count(*) from o where fulfillment = 'pickup'),
    'delivery', (select count(*) from o where fulfillment = 'delivery'),
    'revenue_confirmed', (select coalesce(sum(total_confirmed), 0) from o where status = 'delivered'),
    'avg_response_min', (select round(avg(extract(epoch from (responded_at - created_at)) / 60.0))::int from o where responded_at is not null),
    'top_products', coalesce((
      select jsonb_agg(t) from (
        select oi.product_snapshot->>'name_ar' as name, oi.product_snapshot->>'strength' as strength,
               sum(oi.quantity)::int as qty, count(distinct oi.order_id)::int as orders
        from public.order_items oi join o on o.id = oi.order_id
        group by 1, 2 order by 3 desc limit 10) t), '[]'::jsonb),
    'inventory_updates', (select count(*) from public.inventory_updates
                          where pharmacy_id = p_pharmacy and created_at >= p_from and created_at < (p_to + 1)),
    'inventory_total', (select count(*) from public.pharmacy_inventory where pharmacy_id = p_pharmacy),
    'inventory_stale', (select count(*) from public.pharmacy_inventory where pharmacy_id = p_pharmacy
                        and last_updated_at < now() - interval '7 days'),
    'rating_avg', (select rating_avg from public.pharmacies where id = p_pharmacy),
    'rating_count', (select rating_count from public.pharmacies where id = p_pharmacy),
    'recent_reviews', coalesce((
      select jsonb_agg(r) from (
        select rating, comment, created_at from public.order_reviews
        where pharmacy_id = p_pharmacy order by created_at desc limit 5) r), '[]'::jsonb),
    'monthly', coalesce((
      select jsonb_agg(m order by m.month) from (
        select to_char(date_trunc('month', created_at), 'YYYY-MM') as month,
               count(*)::int as orders,
               count(*) filter (where status = 'delivered')::int as completed
        from public.orders where pharmacy_id = p_pharmacy and created_at > now() - interval '12 months'
        group by 1) m), '[]'::jsonb)
  ) into v;
  return v;
end; $$;
grant execute on function public.pharmacy_report(uuid, date, date) to authenticated;

-- ───────────── Admin dashboard ─────────────
create or replace function public.admin_dashboard()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not public.is_admin() then raise exception 'غير مصرح' using errcode = '42501'; end if;
  select jsonb_build_object(
    'pharmacies_total', (select count(*) from public.pharmacies),
    'pharmacies_active', (select count(*) from public.pharmacies where status = 'active'),
    'pharmacies_pending', (select count(*) from public.pharmacies where status = 'pending'),
    'pharmacies_suspended', (select count(*) from public.pharmacies where status = 'suspended'),
    'customers', (select count(*) from public.profiles p
                  where not exists (select 1 from public.pharmacy_staff s where s.user_id = p.id)
                    and not exists (select 1 from public.platform_admins a where a.user_id = p.id)),
    'orders_total', (select count(*) from public.orders),
    'orders_completed', (select count(*) from public.orders where status = 'delivered'),
    'orders_pending', (select count(*) from public.orders where status = 'pending'),
    'orders_in_progress', (select count(*) from public.orders where status in ('accepted','preparing','ready_for_pickup','out_for_delivery')),
    'orders_cancelled', (select count(*) from public.orders where status in ('cancelled','rejected')),
    'orders_today', (select count(*) from public.orders where created_at >= date_trunc('day', now())),
    'mrr', (select coalesce(sum(price_monthly), 0) from public.pharmacy_subscriptions where status = 'active'),
    'paid_this_month', (select coalesce(sum(amount), 0) from public.subscription_payments
                        where status = 'paid' and paid_at >= date_trunc('month', now())),
    'subs_trial', (select count(*) from public.pharmacy_subscriptions where status = 'trial'),
    'subs_expiring_14d', (select count(*) from public.pharmacy_subscriptions
                          where status in ('trial','active') and current_period_end <= current_date + 14),
    'complaints_open', (select count(*) from public.complaints where status in ('open','in_review')),
    'products_pending', (select count(*) from public.products where status = 'pending'),
    'inventory_fresh', (select count(*) from public.pharmacy_inventory where last_updated_at > now() - interval '24 hours'),
    'inventory_recent', (select count(*) from public.pharmacy_inventory where last_updated_at between now() - interval '7 days' and now() - interval '24 hours'),
    'inventory_stale', (select count(*) from public.pharmacy_inventory where last_updated_at < now() - interval '7 days'),
    'daily_orders', coalesce((
      select jsonb_agg(d order by d.day) from (
        select to_char(g.day, 'YYYY-MM-DD') as day,
               (select count(*) from public.orders o where o.created_at >= g.day and o.created_at < g.day + interval '1 day')::int as orders,
               (select count(*) from public.orders o where o.created_at >= g.day and o.created_at < g.day + interval '1 day' and o.status = 'delivered')::int as completed
        from generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()), interval '1 day') g(day)) d), '[]'::jsonb),
    'pharmacy_activity', coalesce((
      select jsonb_agg(a) from (
        select ph.id, ph.name_ar, ph.status,
               (select count(*) from public.orders o where o.pharmacy_id = ph.id and o.created_at > now() - interval '30 days')::int as orders_30d,
               (select max(last_updated_at) from public.pharmacy_inventory i where i.pharmacy_id = ph.id) as last_inventory_update,
               perf.avg_response_min, perf.completion_rate
        from public.pharmacies ph left join public.pharmacy_performance perf on perf.pharmacy_id = ph.id
        where ph.status = 'active'
        order by orders_30d desc limit 10) a), '[]'::jsonb)
  ) into v;
  return v;
end; $$;
grant execute on function public.admin_dashboard() to authenticated;

-- ───────────── Admin analytics for a period ─────────────
create or replace function public.admin_analytics(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not public.is_admin() then raise exception 'غير مصرح' using errcode = '42501'; end if;
  with o as (select * from public.orders where created_at >= p_from and created_at < (p_to + 1))
  select jsonb_build_object(
    'most_active_pharmacies', coalesce((select jsonb_agg(t) from (
        select ph.name_ar as name, count(o.id)::int as orders,
               count(o.id) filter (where o.status = 'delivered')::int as completed,
               round(avg(extract(epoch from (o.responded_at - o.created_at)) / 60.0) filter (where o.responded_at is not null))::int as avg_response_min,
               case when count(o.id) filter (where o.status in ('delivered','rejected','cancelled')) = 0 then null
                    else round(100.0 * count(o.id) filter (where o.status = 'delivered')
                         / count(o.id) filter (where o.status in ('delivered','rejected','cancelled')))::int end as completion_rate
        from o join public.pharmacies ph on ph.id = o.pharmacy_id
        group by ph.id order by 2 desc limit 15) t), '[]'::jsonb),
    'top_products', coalesce((select jsonb_agg(t) from (
        select oi.product_snapshot->>'name_ar' as name, oi.product_snapshot->>'strength' as strength,
               sum(oi.quantity)::int as qty, count(distinct oi.order_id)::int as orders
        from public.order_items oi join o on o.id = oi.order_id
        group by 1, 2 order by 3 desc limit 15) t), '[]'::jsonb),
    'orders_by_area', coalesce((select jsonb_agg(t) from (
        select coalesce(a.name_ar, 'غير محدد') as area, count(o.id)::int as orders
        from o left join public.areas a on a.id = o.area_id
        group by 1 order by 2 desc) t), '[]'::jsonb),
    'customer_activity', jsonb_build_object(
        'active_customers', (select count(distinct customer_id) from o),
        'new_customers', (select count(*) from public.profiles p where p.created_at >= p_from and p.created_at < (p_to + 1)
                          and not exists (select 1 from public.pharmacy_staff s where s.user_id = p.id)),
        'repeat_customers', (select count(*) from (select customer_id from o group by 1 having count(*) > 1) r)),
    'completion', jsonb_build_object(
        'total', (select count(*) from o),
        'delivered', (select count(*) from o where status = 'delivered'),
        'rejected', (select count(*) from o where status = 'rejected'),
        'cancelled', (select count(*) from o where status = 'cancelled'),
        'avg_response_min', (select round(avg(extract(epoch from (responded_at - created_at)) / 60.0))::int from o where responded_at is not null)),
    'inventory_reliability', coalesce((select jsonb_agg(t) from (
        -- share of accepted order lines the pharmacy confirmed available (higher = listings match reality)
        select ph.name_ar as name,
               count(oi.id) filter (where oi.is_available_confirmed is not null)::int as lines_checked,
               case when count(oi.id) filter (where oi.is_available_confirmed is not null) = 0 then null
                    else round(100.0 * count(oi.id) filter (where oi.is_available_confirmed)
                         / count(oi.id) filter (where oi.is_available_confirmed is not null))::int end as reliability,
               (select count(*) from public.inventory_updates u where u.pharmacy_id = ph.id
                  and u.created_at >= p_from and u.created_at < (p_to + 1))::int as updates
        from public.pharmacies ph
        left join o on o.pharmacy_id = ph.id
        left join public.order_items oi on oi.order_id = o.id
        where ph.status = 'active'
        group by ph.id order by 3 desc nulls last) t), '[]'::jsonb),
    'subscription_revenue', jsonb_build_object(
        'paid', (select coalesce(sum(amount), 0) from public.subscription_payments where status = 'paid' and paid_at >= p_from and paid_at < (p_to + 1)),
        'pending', (select coalesce(sum(amount), 0) from public.subscription_payments where status in ('pending','overdue')),
        'by_plan', coalesce((select jsonb_agg(t) from (
            select pl.name_ar as plan, count(s.id)::int as pharmacies, coalesce(sum(s.price_monthly) filter (where s.status = 'active'), 0) as mrr
            from public.subscription_plans pl left join public.pharmacy_subscriptions s on s.plan_id = pl.id and s.status in ('trial','active','past_due')
            group by pl.id order by pl.price_monthly) t), '[]'::jsonb))
  ) into v;
  return v;
end; $$;
grant execute on function public.admin_analytics(date, date) to authenticated;

-- ───────────── Admin: customers list with order counts ─────────────
create or replace function public.admin_customers(p_query text default null, p_limit integer default 50, p_offset integer default 0)
returns table (id uuid, full_name text, phone text, is_active boolean, created_at timestamptz,
               orders_count bigint, last_order_at timestamptz, complaints_count bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'غير مصرح' using errcode = '42501'; end if;
  return query
    select p.id, p.full_name, p.phone, p.is_active, p.created_at,
           (select count(*) from public.orders o where o.customer_id = p.id),
           (select max(o.created_at) from public.orders o where o.customer_id = p.id),
           (select count(*) from public.complaints c where c.customer_id = p.id)
    from public.profiles p
    where not exists (select 1 from public.pharmacy_staff s where s.user_id = p.id)
      and not exists (select 1 from public.platform_admins a where a.user_id = p.id)
      and (p_query is null or p_query = '' or p.phone like '%' || p_query || '%' or p.full_name ilike '%' || p_query || '%')
    order by p.created_at desc
    limit least(p_limit, 200) offset p_offset;
end; $$;
grant execute on function public.admin_customers(text, integer, integer) to authenticated;

-- Subscription housekeeping: mark lapsed trials / periods (run daily via pg_cron or the admin button)
create or replace function public.refresh_subscription_statuses()
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not (public.is_super_admin() or current_user in ('postgres', 'service_role')) then
    raise exception 'غير مصرح' using errcode = '42501';
  end if;
  update public.pharmacy_subscriptions set status = case when status = 'trial' then 'expired'::public.subscription_status else 'past_due'::public.subscription_status end
   where status in ('trial', 'active') and current_period_end < current_date;
  get diagnostics n = row_count;
  return n;
end; $$;
grant execute on function public.refresh_subscription_statuses() to authenticated;
