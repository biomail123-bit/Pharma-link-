-- Pharma Link: search, comparison, ordering, status machine, reviews, notifications.
-- These SECURITY DEFINER functions are the only cross-tenant read path and the only
-- way to create or move an order. Each checks the caller itself.

-- ───────────── Notifications helper ─────────────
create or replace function public.notify_user(p_user uuid, p_title text, p_body text, p_link text)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, title, body, link) values (p_user, p_title, p_body, p_link);
$$;
revoke execute on function public.notify_user(uuid, text, text, text) from public, anon, authenticated;

create or replace function public.notify_pharmacy(p_pharmacy uuid, p_title text, p_body text, p_link text)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, title, body, link)
  select s.user_id, p_title, p_body, p_link from public.pharmacy_staff s
  where s.pharmacy_id = p_pharmacy and s.is_active;
$$;
revoke execute on function public.notify_pharmacy(uuid, text, text, text) from public, anon, authenticated;

create or replace function public.status_label_ar(s public.order_status)
returns text language sql immutable as $$
  select case s
    when 'pending' then 'في انتظار تأكيد الصيدلية'
    when 'accepted' then 'تم قبول الطلب'
    when 'rejected' then 'تم رفض الطلب'
    when 'preparing' then 'جاري تجهيز الطلب'
    when 'ready_for_pickup' then 'جاهز للاستلام من الصيدلية'
    when 'out_for_delivery' then 'خرج للتوصيل'
    when 'delivered' then 'تم التسليم'
    when 'cancelled' then 'تم إلغاء الطلب'
  end;
$$;

-- ───────────── Pharmacy performance (used by ranking) ─────────────
create or replace view public.pharmacy_performance
with (security_invoker = false) as
select
  ph.id as pharmacy_id,
  count(o.*) filter (where o.created_at > now() - interval '90 days') as orders_90d,
  round(avg(extract(epoch from (o.responded_at - o.created_at)) / 60.0)
        filter (where o.responded_at is not null and o.created_at > now() - interval '90 days'))::int as avg_response_min,
  case when count(o.*) filter (where o.status in ('delivered','rejected','cancelled') and o.created_at > now() - interval '90 days') = 0 then null
       else round(100.0 * count(o.*) filter (where o.status = 'delivered' and o.created_at > now() - interval '90 days')
                  / count(o.*) filter (where o.status in ('delivered','rejected','cancelled') and o.created_at > now() - interval '90 days'))::int
  end as completion_rate
from public.pharmacies ph
left join public.orders o on o.pharmacy_id = ph.id
group by ph.id;
revoke all on public.pharmacy_performance from anon, authenticated;

-- ───────────── Product search (public) ─────────────
-- Returns approved products matching name / brand / active ingredient / barcode,
-- with how many active pharmacies report it available and the lowest price.
create or replace function public.search_products(
  p_query text default null,
  p_category integer default null,
  p_area integer default null,
  p_limit integer default 30,
  p_offset integer default 0
)
returns table (
  id uuid, name_ar text, name_en text, brand text, barcode text, active_ingredient text,
  strength text, dosage_form text, pack_size text, category_id integer, image_url text,
  regulatory_class public.regulatory_class, offers_count bigint, min_price numeric
)
language sql stable security definer set search_path = '' as $$
  with q as (select lower(trim(coalesce(p_query, ''))) as t)
  select p.id, p.name_ar, p.name_en, p.brand, p.barcode, p.active_ingredient, p.strength, p.dosage_form,
         p.pack_size, p.category_id, p.image_url, p.regulatory_class,
         count(i.id) as offers_count, min(i.price) as min_price
  from public.products p
  cross join q
  left join (public.pharmacy_inventory i
             join public.pharmacies ph on ph.id = i.pharmacy_id and ph.status = 'active'
               and (p_area is null or ph.area_id = p_area
                    or exists (select 1 from public.pharmacy_service_areas sa where sa.pharmacy_id = ph.id and sa.area_id = p_area)))
    on i.product_id = p.id and i.is_available
  where p.status = 'approved' and p.is_active
    and (p_category is null or p.category_id = p_category
         or p.category_id in (select c.id from public.categories c where c.parent_id = p_category))
    and (q.t = '' or p.barcode = q.t or p.search_text like '%' || q.t || '%'
         or extensions.similarity(p.search_text, q.t) > 0.25)
  group by p.id, q.t
  order by (q.t <> '' and p.barcode = q.t) desc,
           (q.t <> '' and p.search_text like q.t || '%') desc,
           count(i.id) desc, p.name_ar
  limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0);
$$;
grant execute on function public.search_products(text, integer, integer, integer, integer) to anon, authenticated;

-- ───────────── Pharmacy offers for one product (public comparison) ─────────────
-- Only public fields: never quantity, never other pharmacies' private dashboard data.
create or replace function public.get_product_offers(
  p_product uuid,
  p_area integer default null,
  p_lat double precision default null,
  p_lng double precision default null
)
returns table (
  pharmacy_id uuid, pharmacy_name text, logo_url text, area_id integer, area_name text, address_line text,
  rating_avg numeric, rating_count integer, price numeric, is_available boolean, stock_hint text,
  last_updated_at timestamptz, freshness text, pickup_enabled boolean, delivery_enabled boolean,
  delivers_to_area boolean, delivery_fee numeric, free_delivery_min numeric, delivery_eta_min integer,
  distance_km numeric, avg_response_min integer, completion_rate integer, working_hours jsonb, is_24h boolean,
  is_demo boolean
)
language sql stable security definer set search_path = '' as $$
  select ph.id, ph.name_ar, ph.logo_url, ph.area_id, a.name_ar, ph.address_line,
         ph.rating_avg, ph.rating_count, i.price, i.is_available,
         case when not i.is_available then 'unavailable'
              when i.quantity is null then 'unknown'
              when i.quantity <= 3 then 'low'
              else 'in_stock' end,
         i.last_updated_at,
         case when i.last_updated_at > now() - interval '24 hours' then 'fresh'
              when i.last_updated_at > now() - interval '7 days' then 'recent'
              else 'stale' end,
         ph.pickup_enabled,
         ph.delivery_enabled,
         (ph.delivery_enabled and (p_area is null or ph.area_id = p_area or sa.area_id is not null)),
         coalesce(sa.delivery_fee, ph.delivery_fee),
         ph.free_delivery_min,
         coalesce(sa.eta_min, ph.delivery_eta_min),
         case when p_lat is not null and p_lng is not null and ph.lat is not null and ph.lng is not null then
           round((6371 * 2 * asin(sqrt(
             power(sin(radians(ph.lat - p_lat) / 2), 2) +
             cos(radians(p_lat)) * cos(radians(ph.lat)) * power(sin(radians(ph.lng - p_lng) / 2), 2)
           )))::numeric, 1)
         end,
         perf.avg_response_min, perf.completion_rate, ph.working_hours, ph.is_24h, ph.is_demo
  from public.pharmacy_inventory i
  join public.pharmacies ph on ph.id = i.pharmacy_id and ph.status = 'active'
  join public.areas a on a.id = ph.area_id
  left join public.pharmacy_service_areas sa on sa.pharmacy_id = ph.id and sa.area_id = p_area
  left join public.pharmacy_performance perf on perf.pharmacy_id = ph.id
  where i.product_id = p_product
  order by i.is_available desc, ph.name_ar;  -- neutral order; the client sorts by the customer's choice
$$;
grant execute on function public.get_product_offers(uuid, integer, double precision, double precision) to anon, authenticated;

-- Offers for several products at once in one pharmacy (cart re-check / alternatives).
create or replace function public.get_pharmacy_offers(p_pharmacy uuid, p_products uuid[])
returns table (product_id uuid, price numeric, is_available boolean, last_updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select i.product_id, i.price, i.is_available, i.last_updated_at
  from public.pharmacy_inventory i
  join public.pharmacies ph on ph.id = i.pharmacy_id and ph.status = 'active'
  where i.pharmacy_id = p_pharmacy and i.product_id = any(p_products);
$$;
grant execute on function public.get_pharmacy_offers(uuid, uuid[]) to anon, authenticated;

-- ───────────── Place order ─────────────
-- p_items: [{"product_id": "...", "quantity": 2}, ...]
create or replace function public.place_order(
  p_pharmacy uuid,
  p_fulfillment public.fulfillment_type,
  p_items jsonb,
  p_address uuid default null,
  p_note text default null,
  p_replaces_order uuid default null
)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_ph public.pharmacies%rowtype;
  v_addr public.customer_addresses%rowtype;
  v_fee numeric := 0;
  v_eta integer;
  v_subtotal numeric := 0;
  v_order uuid;
  v_item jsonb;
  v_inv record;
  v_count integer := 0;
  v_area integer;
  v_open integer;
begin
  if v_uid is null then raise exception 'يجب تسجيل الدخول' using errcode = '28000'; end if;
  select * into v_profile from public.profiles where id = v_uid;
  if not found or not v_profile.is_active then raise exception 'الحساب غير مفعل' using errcode = '42501'; end if;
  if v_profile.phone is null then raise exception 'رقم الهاتف مطلوب لإتمام الطلب' using errcode = '22023'; end if;
  if coalesce(trim(v_profile.full_name), '') = '' then raise exception 'الاسم مطلوب لإتمام الطلب' using errcode = '22023'; end if;

  select count(*) into v_open from public.orders
   where customer_id = v_uid and status = 'pending' and created_at > now() - interval '1 hour';
  if v_open >= 5 then raise exception 'لديك طلبات كثيرة قيد الانتظار، انتظر رد الصيدليات' using errcode = '22023'; end if;

  select * into v_ph from public.pharmacies where id = p_pharmacy;
  if not found or v_ph.status <> 'active' then raise exception 'الصيدلية غير متاحة' using errcode = '22023'; end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 50 then
    raise exception 'السلة فارغة أو غير صالحة' using errcode = '22023';
  end if;

  if p_fulfillment = 'pickup' then
    if not v_ph.pickup_enabled then raise exception 'الاستلام من الصيدلية غير متاح' using errcode = '22023'; end if;
    v_area := v_ph.area_id;
  else
    if not v_ph.delivery_enabled then raise exception 'التوصيل غير متاح من هذه الصيدلية' using errcode = '22023'; end if;
    select * into v_addr from public.customer_addresses where id = p_address and customer_id = v_uid;
    if not found then raise exception 'اختر عنوان التوصيل' using errcode = '22023'; end if;
    v_area := v_addr.area_id;
    if v_addr.area_id = v_ph.area_id then
      v_fee := v_ph.delivery_fee; v_eta := v_ph.delivery_eta_min;
    else
      select coalesce(sa.delivery_fee, v_ph.delivery_fee), coalesce(sa.eta_min, v_ph.delivery_eta_min)
        into v_fee, v_eta
        from public.pharmacy_service_areas sa where sa.pharmacy_id = v_ph.id and sa.area_id = v_addr.area_id;
      if not found then raise exception 'الصيدلية لا توصل إلى منطقتك' using errcode = '22023'; end if;
    end if;
  end if;

  if p_replaces_order is not null and not exists (
    select 1 from public.orders where id = p_replaces_order and customer_id = v_uid and status in ('rejected', 'cancelled')
  ) then
    raise exception 'الطلب الأصلي غير صالح' using errcode = '22023';
  end if;

  insert into public.orders (customer_id, pharmacy_id, area_id, fulfillment, customer_name, customer_phone,
                             delivery_address, subtotal_estimated, delivery_fee, total_estimated,
                             delivery_eta_min, customer_note, replaces_order_id, is_demo)
  values (v_uid, v_ph.id, v_area, p_fulfillment, v_profile.full_name, v_profile.phone,
          case when p_fulfillment = 'delivery' then jsonb_build_object(
            'label', v_addr.label, 'area_id', v_addr.area_id,
            'area_name', (select name_ar from public.areas where id = v_addr.area_id),
            'address_line', v_addr.address_line, 'building', v_addr.building, 'floor', v_addr.floor,
            'apartment', v_addr.apartment, 'landmark', v_addr.landmark, 'lat', v_addr.lat, 'lng', v_addr.lng) end,
          0, 0, 0, v_eta, nullif(trim(p_note), ''), p_replaces_order, v_ph.is_demo)
  returning id into v_order;

  for v_item in select * from jsonb_array_elements(p_items) loop
    if (v_item->>'quantity')::int is null or (v_item->>'quantity')::int not between 1 and 100 then
      raise exception 'كمية غير صالحة' using errcode = '22023';
    end if;
    select i.price, i.is_available, i.last_updated_at, p.id as product_id, p.name_ar, p.name_en, p.brand,
           p.strength, p.dosage_form, p.pack_size, p.regulatory_class, p.barcode
      into v_inv
      from public.pharmacy_inventory i join public.products p on p.id = i.product_id
     where i.pharmacy_id = v_ph.id and i.product_id = (v_item->>'product_id')::uuid
       and p.status = 'approved' and p.is_active;
    if not found or not v_inv.is_available then
      raise exception 'أحد المنتجات غير متاح في هذه الصيدلية' using errcode = '22023';
    end if;
    insert into public.order_items (order_id, product_id, product_snapshot, quantity, unit_price_estimated, inventory_updated_at)
    values (v_order, v_inv.product_id,
            jsonb_build_object('name_ar', v_inv.name_ar, 'name_en', v_inv.name_en, 'brand', v_inv.brand,
                               'strength', v_inv.strength, 'dosage_form', v_inv.dosage_form,
                               'pack_size', v_inv.pack_size, 'regulatory_class', v_inv.regulatory_class,
                               'barcode', v_inv.barcode),
            (v_item->>'quantity')::int, v_inv.price, v_inv.last_updated_at);
    v_subtotal := v_subtotal + v_inv.price * (v_item->>'quantity')::int;
    v_count := v_count + 1;
  end loop;

  if p_fulfillment = 'delivery' and v_ph.free_delivery_min is not null and v_subtotal >= v_ph.free_delivery_min then
    v_fee := 0;
  end if;

  update public.orders set subtotal_estimated = v_subtotal, delivery_fee = coalesce(v_fee, 0),
         total_estimated = v_subtotal + coalesce(v_fee, 0)
   where id = v_order;

  insert into public.order_status_history (order_id, from_status, to_status, actor_id, actor_role, note)
  values (v_order, null, 'pending', v_uid, 'customer', null);

  perform public.notify_pharmacy(v_ph.id, 'طلب جديد',
    'طلب ' || (select order_number from public.orders where id = v_order) || ' بانتظار التأكيد',
    '/pharmacy/orders/' || v_order);

  return v_order;
end; $$;
revoke execute on function public.place_order(uuid, public.fulfillment_type, jsonb, uuid, text, uuid) from public, anon;
grant execute on function public.place_order(uuid, public.fulfillment_type, jsonb, uuid, text, uuid) to authenticated;

-- ───────────── Order status machine ─────────────
-- p_items (on accept only): [{"id": "<order_item id>", "is_available": true, "unit_price": 45.5}, ...]
create or replace function public.set_order_status(
  p_order uuid,
  p_status public.order_status,
  p_note text default null,
  p_items jsonb default null,
  p_delivery_method public.delivery_method default null
)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_o public.orders%rowtype;
  v_role text;
  v_ok boolean := false;
  v_item jsonb;
  v_sub numeric;
  v_avail integer;
begin
  if v_uid is null then raise exception 'يجب تسجيل الدخول' using errcode = '28000'; end if;
  select * into v_o from public.orders where id = p_order for update;
  if not found then raise exception 'الطلب غير موجود' using errcode = 'P0002'; end if;

  if public.is_pharmacy_member(v_o.pharmacy_id) then v_role := 'pharmacy';
  elsif v_o.customer_id = v_uid then v_role := 'customer';
  elsif public.is_admin() then v_role := 'admin';
  else raise exception 'غير مصرح' using errcode = '42501';
  end if;

  -- allowed transitions per actor
  v_ok := case v_role
    when 'pharmacy' then
      (v_o.status = 'pending' and p_status in ('accepted', 'rejected'))
      or (v_o.status = 'accepted' and p_status in ('preparing', 'cancelled'))
      or (v_o.status = 'preparing' and v_o.fulfillment = 'pickup' and p_status in ('ready_for_pickup', 'cancelled'))
      or (v_o.status = 'preparing' and v_o.fulfillment = 'delivery' and p_status in ('out_for_delivery', 'cancelled'))
      or (v_o.status in ('ready_for_pickup', 'out_for_delivery') and p_status in ('delivered', 'cancelled'))
    when 'customer' then
      v_o.status in ('pending', 'accepted') and p_status = 'cancelled'
    when 'admin' then
      v_o.status not in ('delivered', 'rejected', 'cancelled') and p_status = 'cancelled'
    else false end;

  if not v_ok then
    raise exception 'لا يمكن تغيير حالة الطلب من % إلى %', v_o.status, p_status using errcode = '22023';
  end if;

  if p_status in ('rejected', 'cancelled') and coalesce(trim(p_note), '') = '' then
    raise exception 'يجب ذكر السبب' using errcode = '22023';
  end if;

  if p_status = 'accepted' then
    if p_items is null or jsonb_typeof(p_items) <> 'array' then
      raise exception 'يجب تأكيد توفر وسعر كل منتج' using errcode = '22023';
    end if;
    for v_item in select * from jsonb_array_elements(p_items) loop
      if (v_item->>'unit_price')::numeric is null or (v_item->>'unit_price')::numeric <= 0 then
        raise exception 'سعر غير صالح' using errcode = '22023';
      end if;
      update public.order_items
         set is_available_confirmed = coalesce((v_item->>'is_available')::boolean, false),
             unit_price_confirmed = (v_item->>'unit_price')::numeric
       where id = (v_item->>'id')::uuid and order_id = v_o.id;
    end loop;
    if exists (select 1 from public.order_items where order_id = v_o.id and is_available_confirmed is null) then
      raise exception 'يجب تأكيد كل المنتجات في الطلب' using errcode = '22023';
    end if;
    select count(*) filter (where is_available_confirmed),
           coalesce(sum(unit_price_confirmed * quantity) filter (where is_available_confirmed), 0)
      into v_avail, v_sub
      from public.order_items where order_id = v_o.id;
    if v_avail = 0 then
      raise exception 'لا يوجد منتج متاح؛ استخدم الرفض بدلاً من القبول' using errcode = '22023';
    end if;
    update public.orders set subtotal_confirmed = v_sub, total_confirmed = v_sub + delivery_fee,
           accepted_at = now(), responded_at = coalesce(responded_at, now())
     where id = v_o.id;
  end if;

  if p_status = 'out_for_delivery' then
    if p_delivery_method is null then raise exception 'اختر طريقة التوصيل' using errcode = '22023'; end if;
    update public.orders set delivery_method = p_delivery_method where id = v_o.id;
  end if;

  update public.orders set
    status = p_status,
    rejection_reason = case when p_status = 'rejected' then p_note else rejection_reason end,
    cancellation_reason = case when p_status = 'cancelled' then p_note else cancellation_reason end,
    cancelled_by = case when p_status = 'cancelled' then v_role else cancelled_by end,
    pharmacy_note = case when v_role = 'pharmacy' and p_status not in ('rejected', 'cancelled') and p_note is not null then p_note else pharmacy_note end,
    responded_at = case when p_status in ('accepted', 'rejected') then coalesce(responded_at, now()) else responded_at end,
    completed_at = case when p_status in ('delivered', 'rejected', 'cancelled') then now() else completed_at end
  where id = v_o.id;

  insert into public.order_status_history (order_id, from_status, to_status, actor_id, actor_role, note)
  values (v_o.id, v_o.status, p_status, v_uid, v_role, nullif(trim(p_note), ''));

  if v_role <> 'customer' then
    perform public.notify_user(v_o.customer_id, 'طلب ' || v_o.order_number, public.status_label_ar(p_status), '/orders/' || v_o.id);
  end if;
  if v_role <> 'pharmacy' then
    perform public.notify_pharmacy(v_o.pharmacy_id, 'طلب ' || v_o.order_number, public.status_label_ar(p_status) ||
      case when p_note is not null then ' — ' || p_note else '' end, '/pharmacy/orders/' || v_o.id);
  end if;

  select * into v_o from public.orders where id = p_order;
  return v_o;
end; $$;
revoke execute on function public.set_order_status(uuid, public.order_status, text, jsonb, public.delivery_method) from public, anon;
grant execute on function public.set_order_status(uuid, public.order_status, text, jsonb, public.delivery_method) to authenticated;

-- ───────────── Alternatives for a rejected / cancelled order ─────────────
-- Pharmacies (other than the original) that report every item available.
create or replace function public.get_order_alternatives(p_order uuid)
returns table (pharmacy_id uuid, pharmacy_name text, rating_avg numeric, items_total numeric,
               items_available integer, items_count integer, last_updated_at timestamptz,
               pickup_enabled boolean, delivery_enabled boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_o public.orders%rowtype;
begin
  select * into v_o from public.orders where id = p_order and customer_id = auth.uid();
  if not found then raise exception 'غير مصرح' using errcode = '42501'; end if;
  return query
    select ph.id, ph.name_ar, ph.rating_avg,
           sum(i.price * oi.quantity), count(i.id)::int, count(oi.id)::int, min(i.last_updated_at),
           ph.pickup_enabled, ph.delivery_enabled
    from public.pharmacies ph
    cross join public.order_items oi
    left join public.pharmacy_inventory i on i.pharmacy_id = ph.id and i.product_id = oi.product_id and i.is_available
    where oi.order_id = v_o.id and ph.status = 'active' and ph.id <> v_o.pharmacy_id
    group by ph.id
    having count(i.id) > 0
    order by count(i.id) desc, sum(i.price * oi.quantity);
end; $$;
grant execute on function public.get_order_alternatives(uuid) to authenticated;

-- ───────────── Reviews ─────────────
create or replace function public.submit_review(p_order uuid, p_rating smallint, p_comment text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_o public.orders%rowtype;
begin
  select * into v_o from public.orders where id = p_order and customer_id = auth.uid();
  if not found then raise exception 'غير مصرح' using errcode = '42501'; end if;
  if v_o.status <> 'delivered' then raise exception 'يمكن التقييم بعد استلام الطلب فقط' using errcode = '22023'; end if;
  if p_rating not between 1 and 5 then raise exception 'تقييم غير صالح' using errcode = '22023'; end if;
  insert into public.order_reviews (order_id, customer_id, pharmacy_id, rating, comment)
  values (v_o.id, v_o.customer_id, v_o.pharmacy_id, p_rating, nullif(trim(p_comment), ''))
  on conflict (order_id) do update set rating = excluded.rating, comment = excluded.comment, created_at = now();
  update public.pharmacies ph set
    rating_avg = coalesce((select round(avg(rating)::numeric, 2) from public.order_reviews where pharmacy_id = ph.id), 0),
    rating_count = (select count(*) from public.order_reviews where pharmacy_id = ph.id)
  where ph.id = v_o.pharmacy_id;
end; $$;
grant execute on function public.submit_review(uuid, smallint, text) to authenticated;

-- ───────────── Inventory: confirm stale items in bulk ─────────────
create or replace function public.confirm_inventory(p_ids uuid[])
returns integer language plpgsql security invoker set search_path = '' as $$
declare v_n integer;
begin
  -- RLS limits this to the caller's own pharmacy rows; the update trigger restamps and logs.
  update public.pharmacy_inventory set price = price where id = any(p_ids);
  get diagnostics v_n = row_count;
  return v_n;
end; $$;
grant execute on function public.confirm_inventory(uuid[]) to authenticated;

-- ───────────── Pharmacy self-registration (pending approval) ─────────────
create or replace function public.register_pharmacy(
  p_name text, p_license text, p_phone text, p_area integer, p_address text, p_owner_name text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'يجب تسجيل الدخول' using errcode = '28000'; end if;
  if exists (select 1 from public.pharmacy_staff where user_id = v_uid and role = 'owner') then
    raise exception 'لديك صيدلية مسجلة بالفعل' using errcode = '22023';
  end if;
  if coalesce(trim(p_license), '') = '' then raise exception 'رقم الترخيص مطلوب' using errcode = '22023'; end if;
  insert into public.pharmacies (name_ar, license_number, phone, area_id, address_line, status, created_by)
  values (trim(p_name), trim(p_license), trim(p_phone), p_area, trim(p_address), 'pending', v_uid)
  returning id into v_id;
  insert into public.pharmacy_staff (pharmacy_id, user_id, role) values (v_id, v_uid, 'owner');
  if p_owner_name is not null then
    update public.profiles set full_name = trim(p_owner_name) where id = v_uid and full_name is null;
  end if;
  insert into public.notifications (user_id, title, body, link)
  select a.user_id, 'طلب انضمام صيدلية', trim(p_name), '/admin/pharmacies/' || v_id
  from public.platform_admins a where a.role = 'super_admin';
  return v_id;
end; $$;
grant execute on function public.register_pharmacy(text, text, text, integer, text, text) to authenticated;

-- ───────────── Admin: set pharmacy status (approve / suspend) ─────────────
create or replace function public.admin_set_pharmacy_status(p_pharmacy uuid, p_status public.pharmacy_status, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_plan smallint; v_days integer; v_price numeric;
begin
  if not public.is_super_admin() then raise exception 'غير مصرح' using errcode = '42501'; end if;
  if p_status in ('suspended', 'rejected') and coalesce(trim(p_reason), '') = '' then
    raise exception 'يجب ذكر السبب' using errcode = '22023';
  end if;
  update public.pharmacies set status = p_status, status_reason = p_reason,
         approved_at = case when p_status = 'active' then coalesce(approved_at, now()) else approved_at end
   where id = p_pharmacy;
  -- first approval starts a trial on the cheapest active plan if none exists
  if p_status = 'active' and not exists (select 1 from public.pharmacy_subscriptions where pharmacy_id = p_pharmacy) then
    select id, trial_days, price_monthly into v_plan, v_days, v_price
      from public.subscription_plans where is_active order by price_monthly limit 1;
    if v_plan is not null then
      insert into public.pharmacy_subscriptions (pharmacy_id, plan_id, status, price_monthly, trial_ends_at, current_period_end)
      values (p_pharmacy, v_plan, 'trial', v_price, current_date + v_days, current_date + v_days);
    end if;
  end if;
  perform public.notify_pharmacy(p_pharmacy, 'حالة الصيدلية',
    case p_status when 'active' then 'تم تفعيل حساب الصيدلية' when 'suspended' then 'تم إيقاف حساب الصيدلية: ' || p_reason
                  when 'rejected' then 'تم رفض طلب الانضمام: ' || p_reason else 'تم تحديث الحالة' end, '/pharmacy');
end; $$;
grant execute on function public.admin_set_pharmacy_status(uuid, public.pharmacy_status, text) to authenticated;

-- ───────────── Realtime ─────────────
alter publication supabase_realtime add table public.orders;
alter publication supabase_realtime add table public.notifications;
