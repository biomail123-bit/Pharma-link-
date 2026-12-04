-- Pharma Link: manual payment methods (cash / InstaPay / wallet) and pharmacy offers.
-- No payment gateway: money goes straight to the pharmacy, which marks it received.

create type public.payment_method as enum ('cash', 'instapay', 'wallet');
create type public.order_payment_status as enum ('unpaid', 'customer_reported', 'received', 'refunded');

alter table public.pharmacies
  add column payment_methods public.payment_method[] not null default '{cash}',
  add column instapay_address text check (instapay_address is null or char_length(instapay_address) <= 100),
  add column wallet_number text check (wallet_number is null or wallet_number ~ '^\+?[0-9]{10,14}$');

alter table public.orders
  add column payment_method public.payment_method not null default 'cash',
  add column payment_status public.order_payment_status not null default 'unpaid',
  add column payment_reference text check (payment_reference is null or char_length(payment_reference) <= 100),
  add column payment_received_at timestamptz,
  add column payment_received_by uuid references public.profiles(id);

-- Offers created by a pharmacy (discount on a non-prescription product) need admin approval,
-- reusing the promotions table. Discount fields:
alter table public.promotions
  add column discount_percent numeric(5,2) check (discount_percent is null or discount_percent between 1 and 90),
  add column offer_text text check (offer_text is null or char_length(offer_text) <= 120),
  add column is_sponsored boolean not null default false;

-- Pharmacies may propose offers for themselves (draft only; admin approves).
create policy promo_pharmacy_read on public.promotions for select using (pharmacy_id is not null and public.is_pharmacy_member(pharmacy_id));
create policy promo_pharmacy_insert on public.promotions for insert with check (
  pharmacy_id is not null and public.is_pharmacy_manager(pharmacy_id)
  and status = 'draft' and not compliance_reviewed and not is_sponsored and created_by = auth.uid()
);
create policy promo_pharmacy_delete on public.promotions for delete using (
  pharmacy_id is not null and public.is_pharmacy_manager(pharmacy_id) and status = 'draft'
);

-- Public list of live offers, with the pharmacy's current price for product offers.
create or replace function public.get_offers(p_area integer default null)
returns table (id uuid, type public.promotion_type, title_ar text, body_ar text, offer_text text,
               discount_percent numeric, is_sponsored boolean, ends_at timestamptz,
               pharmacy_id uuid, pharmacy_name text, product_id uuid, product_name text, strength text,
               pack_size text, price numeric, offer_price numeric)
language sql stable security definer set search_path = '' as $$
  select pr.id, pr.type, pr.title_ar, pr.body_ar, pr.offer_text, pr.discount_percent, pr.is_sponsored, pr.ends_at,
         ph.id, ph.name_ar, p.id, p.name_ar, p.strength, p.pack_size, i.price,
         case when pr.discount_percent is not null and i.price is not null
              then round(i.price * (100 - pr.discount_percent) / 100, 2) end
  from public.promotions pr
  left join public.pharmacies ph on ph.id = pr.pharmacy_id
  left join public.products p on p.id = pr.product_id
  left join public.pharmacy_inventory i on i.pharmacy_id = pr.pharmacy_id and i.product_id = pr.product_id and i.is_available
  where pr.status = 'active' and pr.compliance_reviewed and now() between pr.starts_at and pr.ends_at
    and (ph.id is null or ph.status = 'active')
    and (p_area is null or pr.area_id is null or pr.area_id = p_area)
    and (pr.product_id is null or i.id is not null)
  order by pr.is_sponsored desc, pr.starts_at desc;
$$;
grant execute on function public.get_offers(integer) to anon, authenticated;

-- place_order v2: adds payment method and applies live product offers of that pharmacy.
drop function public.place_order(uuid, public.fulfillment_type, jsonb, uuid, text, uuid);

create or replace function public.place_order(
  p_pharmacy uuid,
  p_fulfillment public.fulfillment_type,
  p_items jsonb,
  p_payment public.payment_method default 'cash',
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
  v_area integer;
  v_open integer;
  v_price numeric;
  v_disc numeric;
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
  if not (p_payment = any(v_ph.payment_methods)) then
    raise exception 'طريقة الدفع غير متاحة في هذه الصيدلية' using errcode = '22023';
  end if;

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
                             delivery_eta_min, customer_note, replaces_order_id, is_demo, payment_method)
  values (v_uid, v_ph.id, v_area, p_fulfillment, v_profile.full_name, v_profile.phone,
          case when p_fulfillment = 'delivery' then jsonb_build_object(
            'label', v_addr.label, 'area_id', v_addr.area_id,
            'area_name', (select name_ar from public.areas where id = v_addr.area_id),
            'address_line', v_addr.address_line, 'building', v_addr.building, 'floor', v_addr.floor,
            'apartment', v_addr.apartment, 'landmark', v_addr.landmark, 'lat', v_addr.lat, 'lng', v_addr.lng) end,
          0, 0, 0, v_eta, nullif(trim(p_note), ''), p_replaces_order, v_ph.is_demo, p_payment)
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
    select max(pr.discount_percent) into v_disc from public.promotions pr
     where pr.pharmacy_id = v_ph.id and pr.product_id = v_inv.product_id and pr.status = 'active'
       and pr.compliance_reviewed and now() between pr.starts_at and pr.ends_at;
    v_price := case when v_disc is not null then round(v_inv.price * (100 - v_disc) / 100, 2) else v_inv.price end;
    insert into public.order_items (order_id, product_id, product_snapshot, quantity, unit_price_estimated, inventory_updated_at)
    values (v_order, v_inv.product_id,
            jsonb_build_object('name_ar', v_inv.name_ar, 'name_en', v_inv.name_en, 'brand', v_inv.brand,
                               'strength', v_inv.strength, 'dosage_form', v_inv.dosage_form,
                               'pack_size', v_inv.pack_size, 'regulatory_class', v_inv.regulatory_class,
                               'barcode', v_inv.barcode, 'list_price', v_inv.price, 'discount_percent', v_disc),
            (v_item->>'quantity')::int, v_price, v_inv.last_updated_at);
    v_subtotal := v_subtotal + v_price * (v_item->>'quantity')::int;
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
revoke execute on function public.place_order(uuid, public.fulfillment_type, jsonb, public.payment_method, uuid, text, uuid) from public, anon;
grant execute on function public.place_order(uuid, public.fulfillment_type, jsonb, public.payment_method, uuid, text, uuid) to authenticated;

-- Customer reports a transfer (InstaPay / wallet) with its reference number.
create or replace function public.report_payment(p_order uuid, p_reference text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_o public.orders%rowtype;
begin
  select * into v_o from public.orders where id = p_order and customer_id = auth.uid() for update;
  if not found then raise exception 'غير مصرح' using errcode = '42501'; end if;
  if v_o.payment_method = 'cash' then raise exception 'الطلب مدفوع كاش عند الاستلام' using errcode = '22023'; end if;
  if v_o.status not in ('accepted', 'preparing', 'ready_for_pickup', 'out_for_delivery') then
    raise exception 'يمكن التحويل بعد قبول الصيدلية للطلب فقط' using errcode = '22023';
  end if;
  if v_o.payment_status = 'received' then raise exception 'تم تأكيد الدفع بالفعل' using errcode = '22023'; end if;
  if coalesce(trim(p_reference), '') = '' then raise exception 'اكتب رقم العملية' using errcode = '22023'; end if;
  update public.orders set payment_status = 'customer_reported', payment_reference = trim(p_reference) where id = v_o.id;
  insert into public.order_status_history (order_id, from_status, to_status, actor_id, actor_role, note)
  values (v_o.id, v_o.status, v_o.status, auth.uid(), 'customer', 'أبلغ العميل عن تحويل: ' || trim(p_reference));
  perform public.notify_pharmacy(v_o.pharmacy_id, 'تحويل من العميل', 'طلب ' || v_o.order_number || ' · رقم العملية ' || trim(p_reference),
                                 '/pharmacy/orders/' || v_o.id);
end; $$;
grant execute on function public.report_payment(uuid, text) to authenticated;

-- Pharmacy marks the money as received (manual, by hand).
create or replace function public.mark_payment_received(p_order uuid, p_received boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare v_o public.orders%rowtype;
begin
  select * into v_o from public.orders where id = p_order for update;
  if not found or not public.is_pharmacy_member(v_o.pharmacy_id) then raise exception 'غير مصرح' using errcode = '42501'; end if;
  if v_o.status in ('pending', 'rejected') then raise exception 'اقبل الطلب أولاً' using errcode = '22023'; end if;
  update public.orders set payment_status = case when p_received then 'received'::public.order_payment_status else 'unpaid'::public.order_payment_status end,
         payment_received_at = case when p_received then now() end,
         payment_received_by = case when p_received then auth.uid() end
   where id = v_o.id;
  insert into public.order_status_history (order_id, from_status, to_status, actor_id, actor_role, note)
  values (v_o.id, v_o.status, v_o.status, auth.uid(), 'pharmacy', case when p_received then 'تم تأكيد استلام المبلغ' else 'إلغاء تأكيد استلام المبلغ' end);
  if p_received then
    perform public.notify_user(v_o.customer_id, 'طلب ' || v_o.order_number, 'أكدت الصيدلية استلام المبلغ', '/orders/' || v_o.id);
  end if;
end; $$;
grant execute on function public.mark_payment_received(uuid, boolean) to authenticated;

-- Payment details of the pharmacy are shown to the customer only on an accepted order of theirs.
create or replace function public.get_order_payment_info(p_order uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_o public.orders%rowtype; v_ph public.pharmacies%rowtype;
begin
  select * into v_o from public.orders where id = p_order and customer_id = auth.uid();
  if not found then raise exception 'غير مصرح' using errcode = '42501'; end if;
  if v_o.status not in ('accepted', 'preparing', 'ready_for_pickup', 'out_for_delivery', 'delivered') then
    return null;
  end if;
  select * into v_ph from public.pharmacies where id = v_o.pharmacy_id;
  return jsonb_build_object('instapay_address', case when v_o.payment_method = 'instapay' then v_ph.instapay_address end,
                            'wallet_number', case when v_o.payment_method = 'wallet' then v_ph.wallet_number end,
                            'pharmacy_phone', v_ph.phone);
end; $$;
grant execute on function public.get_order_payment_info(uuid) to authenticated;

-- Offers on prescription products are already blocked by guard_promotion().
