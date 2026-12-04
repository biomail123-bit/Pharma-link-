begin;
-- Pharma Link: "request from the nearest available pharmacy". Safe to run more than once.
-- A second way to order, next to choosing a pharmacy yourself.
--   1. The customer sends a request (items, area, pickup/delivery, payment method, optional max total).
--   2. Every eligible nearby pharmacy sees it (without the customer's name, phone or address).
--   3. The first pharmacy that confirms availability and prices holds it; others can no longer take it.
--   4. The customer sees that pharmacy's name and the final total and confirms with one tap.
--      Only then is a real order created, already accepted, at that pharmacy.
--      If the customer set a maximum total up front, every item is available and the total is within it,
--      the order is confirmed automatically (the customer chose this before sending).
--   5. If a pharmacy says "not available", or the customer says no to an offer, the request goes back to
--      the remaining nearby pharmacies. An order is never moved to a pharmacy the customer has not approved.

do $$ begin create type public.request_status as enum ('open', 'offered', 'confirmed', 'expired', 'cancelled'); exception when duplicate_object then null; end $$;

create sequence if not exists public.request_number_seq start 1001;

create table if not exists public.order_requests (
  id                  uuid primary key default gen_random_uuid(),
  request_number      text not null unique default ('RQ-' || nextval('public.request_number_seq')),
  customer_id         uuid not null references public.profiles(id),
  area_id             integer not null references public.areas(id),
  fulfillment         public.fulfillment_type not null,
  address_id          uuid references public.customer_addresses(id) on delete set null,
  delivery_address    jsonb,
  payment_method      public.payment_method not null default 'cash',
  max_total           numeric(10,2) check (max_total is null or max_total > 0),
  customer_note       text check (customer_note is null or char_length(customer_note) <= 500),
  status              public.request_status not null default 'open',
  declined_pharmacy_ids uuid[] not null default '{}',
  offer_pharmacy_id   uuid references public.pharmacies(id),
  offer_items         jsonb,        -- [{item_id, is_available, unit_price}]
  offer_subtotal      numeric(10,2),
  offer_delivery_fee  numeric(10,2),
  offer_total         numeric(10,2),
  offer_eta_min       integer,
  offer_all_available boolean,
  offered_at          timestamptz,
  offered_by          uuid references public.profiles(id),
  order_id            uuid references public.orders(id),
  cancellation_reason text,
  expires_at          timestamptz not null default (now() + interval '2 hours'),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint req_delivery_needs_address check (fulfillment = 'pickup' or delivery_address is not null)
);
create index if not exists order_requests_status_idx on public.order_requests (status, area_id, created_at desc);
create index if not exists order_requests_customer_idx on public.order_requests (customer_id, created_at desc);
create index if not exists order_requests_offer_idx on public.order_requests (offer_pharmacy_id) where status = 'offered';

create table if not exists public.order_request_items (
  id                uuid primary key default gen_random_uuid(),
  request_id        uuid not null references public.order_requests(id) on delete cascade,
  product_id        uuid not null references public.products(id),
  product_snapshot  jsonb not null,
  quantity          integer not null check (quantity between 1 and 100)
);
create index if not exists order_request_items_req_idx on public.order_request_items (request_id);

alter table public.orders add column if not exists request_id uuid references public.order_requests(id);

drop trigger if exists order_requests_touch on public.order_requests;
create trigger order_requests_touch before update on public.order_requests
  for each row execute function public.touch_updated_at();

alter table public.order_requests enable row level security;
alter table public.order_request_items enable row level security;

-- Customers read their own requests; admins read all. Pharmacies only go through the functions below,
-- which never reveal the customer's identity before the customer confirms.
drop policy if exists req_own_read on public.order_requests;
create policy req_own_read on public.order_requests for select using (customer_id = auth.uid() or public.is_admin());
drop policy if exists req_items_read on public.order_request_items;
create policy req_items_read on public.order_request_items for select using (
  exists (select 1 from public.order_requests r where r.id = order_request_items.request_id)
);

-- ───────────── helpers ─────────────
create or replace function public.expire_order_requests()
returns void language sql security definer set search_path = '' as $$
  update public.order_requests set status = 'expired'
   where status in ('open', 'offered') and expires_at < now();
$$;
revoke execute on function public.expire_order_requests() from public, anon, authenticated;

-- Delivery fee / ETA of a pharmacy for an area. null fee = does not serve that area.
create or replace function public.pharmacy_area_terms(p_pharmacy uuid, p_area integer, p_fulfillment public.fulfillment_type)
returns table (serves boolean, fee numeric, eta integer)
language plpgsql stable security definer set search_path = '' as $$
declare v_ph public.pharmacies%rowtype; v_sa record;
begin
  select * into v_ph from public.pharmacies where id = p_pharmacy;
  if not found or v_ph.status <> 'active' then return query select false, null::numeric, null::integer; return; end if;
  if p_fulfillment = 'pickup' then
    return query select (v_ph.pickup_enabled and v_ph.area_id = p_area), 0::numeric, null::integer; return;
  end if;
  if not v_ph.delivery_enabled then return query select false, null::numeric, null::integer; return; end if;
  if v_ph.area_id = p_area then
    return query select true, v_ph.delivery_fee, v_ph.delivery_eta_min; return;
  end if;
  select coalesce(sa.delivery_fee, v_ph.delivery_fee) as f, coalesce(sa.eta_min, v_ph.delivery_eta_min) as e into v_sa
    from public.pharmacy_service_areas sa where sa.pharmacy_id = p_pharmacy and sa.area_id = p_area;
  if not found then return query select false, null::numeric, null::integer; return; end if;
  return query select true, v_sa.f, v_sa.e;
end; $$;
revoke execute on function public.pharmacy_area_terms(uuid, integer, public.fulfillment_type) from public, anon, authenticated;

-- Active pharmacies that can take this request (serve the area, accept the payment method, not declined).
create or replace function public.request_eligible_pharmacies(p_request uuid)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select ph.id from public.order_requests r
    join public.pharmacies ph on ph.status = 'active'
     and r.payment_method = any(ph.payment_methods)
     and not (ph.id = any(r.declined_pharmacy_ids))
   cross join lateral public.pharmacy_area_terms(ph.id, r.area_id, r.fulfillment) t
   where r.id = p_request and t.serves;
$$;
revoke execute on function public.request_eligible_pharmacies(uuid) from public, anon, authenticated;

-- ───────────── customer: send a request ─────────────
create or replace function public.create_order_request(
  p_fulfillment public.fulfillment_type,
  p_items jsonb,
  p_payment public.payment_method default 'cash',
  p_area integer default null,
  p_address uuid default null,
  p_note text default null,
  p_max_total numeric default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_addr public.customer_addresses%rowtype;
  v_area integer;
  v_req uuid;
  v_item jsonb;
  v_p record;
  v_open integer;
  v_ph uuid;
  v_count integer := 0;
begin
  if v_uid is null then raise exception 'يجب تسجيل الدخول' using errcode = '28000'; end if;
  select * into v_profile from public.profiles where id = v_uid;
  if not found or not v_profile.is_active then raise exception 'الحساب غير مفعل' using errcode = '42501'; end if;
  if v_profile.phone is null then raise exception 'رقم الهاتف مطلوب لإتمام الطلب' using errcode = '22023'; end if;
  if coalesce(trim(v_profile.full_name), '') = '' then raise exception 'الاسم مطلوب لإتمام الطلب' using errcode = '22023'; end if;

  perform public.expire_order_requests();
  select count(*) into v_open from public.order_requests where customer_id = v_uid and status in ('open', 'offered');
  if v_open >= 3 then raise exception 'لديك طلبات مفتوحة كثيرة، انتظر ردها أو ألغِ واحدًا منها' using errcode = '22023'; end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 50 then
    raise exception 'السلة فارغة أو غير صالحة' using errcode = '22023';
  end if;
  if p_max_total is not null and p_max_total <= 0 then raise exception 'الحد الأقصى غير صالح' using errcode = '22023'; end if;

  if p_fulfillment = 'delivery' then
    select * into v_addr from public.customer_addresses where id = p_address and customer_id = v_uid;
    if not found then raise exception 'اختر عنوان التوصيل' using errcode = '22023'; end if;
    v_area := v_addr.area_id;
  else
    if p_area is null or not exists (select 1 from public.areas where id = p_area and is_active) then
      raise exception 'اختر منطقتك' using errcode = '22023';
    end if;
    v_area := p_area;
  end if;

  insert into public.order_requests (customer_id, area_id, fulfillment, address_id, delivery_address, payment_method, max_total, customer_note)
  values (v_uid, v_area, p_fulfillment, case when p_fulfillment = 'delivery' then v_addr.id end,
          case when p_fulfillment = 'delivery' then jsonb_build_object(
            'label', v_addr.label, 'area_id', v_addr.area_id,
            'area_name', (select name_ar from public.areas where id = v_addr.area_id),
            'address_line', v_addr.address_line, 'building', v_addr.building, 'floor', v_addr.floor,
            'apartment', v_addr.apartment, 'landmark', v_addr.landmark, 'lat', v_addr.lat, 'lng', v_addr.lng) end,
          p_payment, p_max_total, nullif(trim(p_note), ''))
  returning id into v_req;

  for v_item in select * from jsonb_array_elements(p_items) loop
    if (v_item->>'quantity')::int is null or (v_item->>'quantity')::int not between 1 and 100 then
      raise exception 'كمية غير صالحة' using errcode = '22023';
    end if;
    select id, name_ar, name_en, brand, strength, dosage_form, pack_size, regulatory_class, barcode into v_p
      from public.products where id = (v_item->>'product_id')::uuid and status = 'approved' and is_active;
    if not found then raise exception 'منتج غير متاح' using errcode = '22023'; end if;
    insert into public.order_request_items (request_id, product_id, product_snapshot, quantity)
    values (v_req, v_p.id, jsonb_build_object('name_ar', v_p.name_ar, 'name_en', v_p.name_en, 'brand', v_p.brand,
              'strength', v_p.strength, 'dosage_form', v_p.dosage_form, 'pack_size', v_p.pack_size,
              'regulatory_class', v_p.regulatory_class, 'barcode', v_p.barcode),
            (v_item->>'quantity')::int);
  end loop;

  for v_ph in select * from public.request_eligible_pharmacies(v_req) loop
    v_count := v_count + 1;
    perform public.notify_pharmacy(v_ph, 'طلب قريب جديد',
      'عميل في منطقتك يطلب ' || jsonb_array_length(p_items) || ' منتج. أول صيدلية تؤكد تأخذ الطلب.', '/pharmacy/requests');
  end loop;
  if v_count = 0 then
    raise exception 'لا توجد صيدلية متاحة في منطقتك لهذه الطريقة حاليًا. جرّب طريقة استلام أو دفع أخرى.' using errcode = '22023';
  end if;
  return v_req;
end; $$;
revoke execute on function public.create_order_request(public.fulfillment_type, jsonb, public.payment_method, integer, uuid, text, numeric) from public, anon;
grant execute on function public.create_order_request(public.fulfillment_type, jsonb, public.payment_method, integer, uuid, text, numeric) to authenticated;

-- How many nearby pharmacies can see a request (for the customer's waiting screen).
create or replace function public.request_reach(p_request uuid)
returns integer language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.order_requests where id = p_request and (customer_id = auth.uid() or public.is_admin())) then
    raise exception 'غير مصرح' using errcode = '42501';
  end if;
  return (select count(*) from public.request_eligible_pharmacies(p_request));
end; $$;
grant execute on function public.request_reach(uuid) to authenticated;

-- ───────────── pharmacy: see nearby requests ─────────────
-- Open requests this pharmacy can take, plus requests it has offered on and that wait for the customer.
-- No customer name, phone or street address is returned.
create or replace function public.pharmacy_nearby_requests(p_pharmacy uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_pharmacy_member(p_pharmacy) then raise exception 'غير مصرح' using errcode = '42501'; end if;
  perform public.expire_order_requests();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'request_number', r.request_number, 'status', r.status, 'fulfillment', r.fulfillment,
      'payment_method', r.payment_method, 'area_name', a.name_ar, 'customer_note', r.customer_note,
      'created_at', r.created_at, 'expires_at', r.expires_at,
      'delivery_fee', t.fee, 'eta_min', t.eta,
      'offer_total', case when r.offer_pharmacy_id = p_pharmacy then r.offer_total end,
      'items', (select jsonb_agg(jsonb_build_object(
                  'id', i.id, 'product_id', i.product_id, 'quantity', i.quantity, 'product', i.product_snapshot,
                  'my_price', inv.price, 'my_available', inv.is_available,
                  'my_discount', (select max(pr.discount_percent) from public.promotions pr
                                   where pr.pharmacy_id = p_pharmacy and pr.product_id = i.product_id and pr.status = 'active'
                                     and pr.compliance_reviewed and now() between pr.starts_at and pr.ends_at))
                  order by i.id)
                from public.order_request_items i
                left join public.pharmacy_inventory inv on inv.pharmacy_id = p_pharmacy and inv.product_id = i.product_id
               where i.request_id = r.id)
    ) order by r.created_at)
    from public.order_requests r
    join public.areas a on a.id = r.area_id
    cross join lateral public.pharmacy_area_terms(p_pharmacy, r.area_id, r.fulfillment) t
    join public.pharmacies ph on ph.id = p_pharmacy
    where (r.status = 'open' and t.serves and r.payment_method = any(ph.payment_methods)
           and not (p_pharmacy = any(r.declined_pharmacy_ids)))
       or (r.status = 'offered' and r.offer_pharmacy_id = p_pharmacy)
  ), '[]'::jsonb);
end; $$;
grant execute on function public.pharmacy_nearby_requests(uuid) to authenticated;

-- Internal: turn the current offer into a real, already-accepted order.
create or replace function public.confirm_request_offer(p_request uuid, p_actor uuid, p_auto boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_r public.order_requests%rowtype;
  v_profile public.profiles%rowtype;
  v_ph public.pharmacies%rowtype;
  v_order uuid;
  v_it record;
  v_off jsonb;
begin
  select * into v_r from public.order_requests where id = p_request for update;
  if v_r.status <> 'offered' then raise exception 'لا يوجد عرض لتأكيده' using errcode = '22023'; end if;
  select * into v_profile from public.profiles where id = v_r.customer_id;
  select * into v_ph from public.pharmacies where id = v_r.offer_pharmacy_id;
  if v_ph.status <> 'active' then raise exception 'الصيدلية لم تعد متاحة' using errcode = '22023'; end if;

  insert into public.orders (customer_id, pharmacy_id, area_id, fulfillment, status, customer_name, customer_phone,
                             delivery_address, subtotal_estimated, subtotal_confirmed, delivery_fee,
                             total_estimated, total_confirmed, delivery_eta_min, customer_note, is_demo,
                             payment_method, request_id, accepted_at, responded_at)
  values (v_r.customer_id, v_ph.id, v_r.area_id, v_r.fulfillment, 'accepted', v_profile.full_name, v_profile.phone,
          v_r.delivery_address, v_r.offer_subtotal, v_r.offer_subtotal, v_r.offer_delivery_fee,
          v_r.offer_total, v_r.offer_total, v_r.offer_eta_min, v_r.customer_note, v_ph.is_demo,
          v_r.payment_method, v_r.id, now(), v_r.offered_at)
  returning id into v_order;

  for v_it in select * from public.order_request_items where request_id = v_r.id loop
    select e into v_off from jsonb_array_elements(v_r.offer_items) e where (e->>'item_id')::uuid = v_it.id;
    insert into public.order_items (order_id, product_id, product_snapshot, quantity,
                                    unit_price_estimated, unit_price_confirmed, is_available_confirmed)
    values (v_order, v_it.product_id, v_it.product_snapshot, v_it.quantity,
            coalesce((v_off->>'unit_price')::numeric, 0),
            case when (v_off->>'is_available')::boolean then (v_off->>'unit_price')::numeric end,
            coalesce((v_off->>'is_available')::boolean, false));
  end loop;

  insert into public.order_status_history (order_id, from_status, to_status, actor_id, actor_role, note)
  values (v_order, null, 'pending', v_r.customer_id, 'customer', 'طلب من أقرب صيدلية ' || v_r.request_number),
         (v_order, 'pending', 'accepted', p_actor, 'customer',
          case when p_auto then 'تأكيد تلقائي: الإجمالي في حدود المبلغ الذي حدده العميل'
               else 'وافق العميل على الصيدلية والإجمالي' end);

  update public.order_requests set status = 'confirmed', order_id = v_order where id = v_r.id;

  perform public.notify_pharmacy(v_ph.id, 'تم تأكيد الطلب',
    'العميل وافق على عرضك. طلب ' || (select order_number from public.orders where id = v_order) || ' جاهز للتجهيز',
    '/pharmacy/orders/' || v_order);
  perform public.notify_user(v_r.customer_id, 'تم تأكيد طلبك',
    v_ph.name_ar || ' · الإجمالي ' || v_r.offer_total || ' ج.م', '/orders/' || v_order);
  return v_order;
end; $$;
revoke execute on function public.confirm_request_offer(uuid, uuid, boolean) from public, anon, authenticated;

-- ───────────── pharmacy: take a request (first one wins) ─────────────
-- p_items: [{item_id, is_available, unit_price}] for every item of the request.
create or replace function public.offer_on_request(p_request uuid, p_pharmacy uuid, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_r public.order_requests%rowtype;
  v_ph public.pharmacies%rowtype;
  v_t record;
  v_it record;
  v_off jsonb;
  v_offers jsonb := '[]'::jsonb;
  v_sub numeric := 0;
  v_avail integer := 0;
  v_all boolean := true;
  v_fee numeric;
  v_total numeric;
  v_order uuid;
begin
  if not public.is_pharmacy_member(p_pharmacy) then raise exception 'غير مصرح' using errcode = '42501'; end if;
  perform public.expire_order_requests();
  select * into v_r from public.order_requests where id = p_request for update;
  if not found then raise exception 'الطلب غير موجود' using errcode = 'P0002'; end if;
  if v_r.status <> 'open' then raise exception 'صيدلية أخرى أخذت هذا الطلب أو انتهى' using errcode = '22023'; end if;
  if p_pharmacy = any(v_r.declined_pharmacy_ids) then raise exception 'هذا الطلب لم يعد متاحًا لصيدليتك' using errcode = '22023'; end if;
  select * into v_ph from public.pharmacies where id = p_pharmacy;
  if not (v_r.payment_method = any(v_ph.payment_methods)) then raise exception 'طريقة الدفع غير مفعلة في صيدليتك' using errcode = '22023'; end if;
  select * into v_t from public.pharmacy_area_terms(p_pharmacy, v_r.area_id, v_r.fulfillment);
  if not v_t.serves then raise exception 'صيدليتك لا تخدم منطقة هذا الطلب' using errcode = '22023'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'يجب تأكيد توفر وسعر كل منتج' using errcode = '22023'; end if;

  for v_it in select * from public.order_request_items where request_id = v_r.id loop
    select e into v_off from jsonb_array_elements(p_items) e where (e->>'item_id')::uuid = v_it.id;
    if v_off is null then raise exception 'يجب تأكيد كل المنتجات في الطلب' using errcode = '22023'; end if;
    if coalesce((v_off->>'is_available')::boolean, false) then
      if (v_off->>'unit_price')::numeric is null or (v_off->>'unit_price')::numeric <= 0 or (v_off->>'unit_price')::numeric >= 1000000 then
        raise exception 'سعر غير صالح' using errcode = '22023';
      end if;
      v_avail := v_avail + 1;
      v_sub := v_sub + (v_off->>'unit_price')::numeric * v_it.quantity;
      v_offers := v_offers || jsonb_build_object('item_id', v_it.id, 'is_available', true, 'unit_price', round((v_off->>'unit_price')::numeric, 2));
    else
      v_all := false;
      v_offers := v_offers || jsonb_build_object('item_id', v_it.id, 'is_available', false, 'unit_price', null);
    end if;
  end loop;
  if v_avail = 0 then raise exception 'لا يوجد منتج متاح؛ استخدم «غير متوفر عندنا» بدلًا من ذلك' using errcode = '22023'; end if;

  v_fee := case when v_r.fulfillment = 'delivery' then coalesce(v_t.fee, 0) else 0 end;
  if v_r.fulfillment = 'delivery' and v_ph.free_delivery_min is not null and v_sub >= v_ph.free_delivery_min then v_fee := 0; end if;
  v_total := v_sub + v_fee;

  update public.order_requests set status = 'offered', offer_pharmacy_id = p_pharmacy, offer_items = v_offers,
         offer_subtotal = v_sub, offer_delivery_fee = v_fee, offer_total = v_total, offer_eta_min = v_t.eta,
         offer_all_available = v_all, offered_at = now(), offered_by = v_uid,
         expires_at = greatest(expires_at, now() + interval '30 minutes')
   where id = v_r.id;

  if v_r.max_total is not null and v_all and v_total <= v_r.max_total then
    v_order := public.confirm_request_offer(v_r.id, v_r.customer_id, true);
    return jsonb_build_object('status', 'confirmed', 'order_id', v_order);
  end if;

  perform public.notify_user(v_r.customer_id, 'صيدلية قبلت طلبك',
    v_ph.name_ar || ' · الإجمالي ' || v_total || ' ج.م. وافق عشان نبدأ التجهيز.', '/requests/' || v_r.id);
  return jsonb_build_object('status', 'offered');
end; $$;
grant execute on function public.offer_on_request(uuid, uuid, jsonb) to authenticated;

-- Pharmacy: "not available here" on an open request, or withdraw its own offer still waiting for the customer.
-- Either way the request goes (back) to the other nearby pharmacies and this pharmacy no longer sees it.
create or replace function public.decline_request(p_request uuid, p_pharmacy uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_r public.order_requests%rowtype;
begin
  if not public.is_pharmacy_member(p_pharmacy) then raise exception 'غير مصرح' using errcode = '42501'; end if;
  select * into v_r from public.order_requests where id = p_request for update;
  if not found then raise exception 'الطلب غير موجود' using errcode = 'P0002'; end if;
  if v_r.status = 'open' then
    update public.order_requests set declined_pharmacy_ids = array_append(declined_pharmacy_ids, p_pharmacy)
     where id = v_r.id and not (p_pharmacy = any(declined_pharmacy_ids));
  elsif v_r.status = 'offered' and v_r.offer_pharmacy_id = p_pharmacy then
    update public.order_requests set status = 'open', declined_pharmacy_ids = array_append(declined_pharmacy_ids, p_pharmacy),
           offer_pharmacy_id = null, offer_items = null, offer_subtotal = null, offer_delivery_fee = null,
           offer_total = null, offer_eta_min = null, offer_all_available = null, offered_at = null, offered_by = null
     where id = v_r.id;
    perform public.notify_user(v_r.customer_id, 'طلب ' || v_r.request_number,
      'الصيدلية سحبت عرضها. بنعرض طلبك على باقي الصيدليات القريبة.', '/requests/' || v_r.id);
  else
    return;
  end if;
  if not exists (select 1 from public.request_eligible_pharmacies(v_r.id)) then
    update public.order_requests set status = 'expired' where id = v_r.id and status = 'open';
    perform public.notify_user(v_r.customer_id, 'طلب ' || v_r.request_number,
      'للأسف مفيش صيدلية قريبة عندها الطلب دلوقتي. جرّب تختار صيدلية بنفسك.', '/requests/' || v_r.id);
  end if;
end; $$;
grant execute on function public.decline_request(uuid, uuid) to authenticated;

-- ───────────── customer: answer the offer ─────────────
-- p_pharmacy must be the pharmacy the customer was shown, so a stale screen can never confirm another one.
create or replace function public.respond_to_request_offer(p_request uuid, p_pharmacy uuid, p_accept boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_r public.order_requests%rowtype; v_order uuid;
begin
  perform public.expire_order_requests();
  select * into v_r from public.order_requests where id = p_request and customer_id = auth.uid() for update;
  if not found then raise exception 'غير مصرح' using errcode = '42501'; end if;
  if v_r.status <> 'offered' or v_r.offer_pharmacy_id is distinct from p_pharmacy then
    raise exception 'العرض تغيّر، راجع الطلب مرة أخرى' using errcode = '22023';
  end if;
  if p_accept then
    v_order := public.confirm_request_offer(v_r.id, auth.uid(), false);
    return jsonb_build_object('status', 'confirmed', 'order_id', v_order);
  end if;
  update public.order_requests set status = 'open', declined_pharmacy_ids = array_append(declined_pharmacy_ids, p_pharmacy),
         offer_pharmacy_id = null, offer_items = null, offer_subtotal = null, offer_delivery_fee = null,
         offer_total = null, offer_eta_min = null, offer_all_available = null, offered_at = null, offered_by = null
   where id = v_r.id;
  perform public.notify_pharmacy(p_pharmacy, 'طلب ' || v_r.request_number, 'العميل لم يوافق على العرض.', '/pharmacy/requests');
  if not exists (select 1 from public.request_eligible_pharmacies(v_r.id)) then
    update public.order_requests set status = 'expired' where id = v_r.id;
    return jsonb_build_object('status', 'expired');
  end if;
  return jsonb_build_object('status', 'open');
end; $$;
grant execute on function public.respond_to_request_offer(uuid, uuid, boolean) to authenticated;

create or replace function public.cancel_order_request(p_request uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_r public.order_requests%rowtype;
begin
  select * into v_r from public.order_requests where id = p_request and customer_id = auth.uid() for update;
  if not found then raise exception 'غير مصرح' using errcode = '42501'; end if;
  if v_r.status not in ('open', 'offered') then raise exception 'لا يمكن إلغاء هذا الطلب الآن' using errcode = '22023'; end if;
  update public.order_requests set status = 'cancelled', cancellation_reason = nullif(trim(p_reason), '') where id = v_r.id;
  if v_r.offer_pharmacy_id is not null then
    perform public.notify_pharmacy(v_r.offer_pharmacy_id, 'طلب ' || v_r.request_number, 'العميل ألغى الطلب.', '/pharmacy/requests');
  end if;
end; $$;
grant execute on function public.cancel_order_request(uuid, text) to authenticated;

-- Customer's request screen: offering pharmacy's public details (name, area, rating) only while offered/confirmed.
create or replace function public.get_request_offer(p_request uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_r public.order_requests%rowtype;
begin
  perform public.expire_order_requests();
  select * into v_r from public.order_requests where id = p_request and (customer_id = auth.uid() or public.is_admin());
  if not found then raise exception 'غير مصرح' using errcode = '42501'; end if;
  if v_r.offer_pharmacy_id is null then return null; end if;
  return (select jsonb_build_object('pharmacy_id', ph.id, 'name_ar', ph.name_ar, 'address_line', ph.address_line,
                                    'area_name', a.name_ar, 'rating_avg', ph.rating_avg, 'rating_count', ph.rating_count,
                                    'items', v_r.offer_items, 'subtotal', v_r.offer_subtotal, 'delivery_fee', v_r.offer_delivery_fee,
                                    'total', v_r.offer_total, 'eta_min', v_r.offer_eta_min, 'all_available', v_r.offer_all_available)
            from public.pharmacies ph join public.areas a on a.id = ph.area_id where ph.id = v_r.offer_pharmacy_id);
end; $$;
grant execute on function public.get_request_offer(uuid) to authenticated;

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'order_requests') then
    alter publication supabase_realtime add table public.order_requests;
  end if;
end $$;

commit;
