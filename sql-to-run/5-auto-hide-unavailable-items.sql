begin;
-- Pharma Link: keep stock honest from what pharmacies say on real orders.
-- When a pharmacy marks an item "not available" while accepting an order, or in its offer on a
-- "nearest pharmacy" request, that item is switched to "not available" in its inventory right away,
-- so the next customer does not order it there. The pharmacy gets a notification and can switch it
-- back on from its inventory page when stock returns. Safe to run more than once.

-- Internal helper: never callable from the app.
create or replace function public.mark_inventory_unavailable_from_order(p_pharmacy uuid, p_product uuid, p_link text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  update public.pharmacy_inventory set is_available = false
   where pharmacy_id = p_pharmacy and product_id = p_product and is_available;
  if found then
    select name_ar into v_name from public.products where id = p_product;
    perform public.notify_pharmacy(p_pharmacy, 'تم إخفاء صنف من مخزونك',
      coalesce(v_name, 'منتج') || ' اتعلّم «غير متوفر» لأنك قلت إنه مش موجود في طلب. فعّله تاني من صفحة المخزون أول ما يرجع.',
      coalesce(p_link, '/pharmacy/inventory'));
  end if;
end; $$;
revoke execute on function public.mark_inventory_unavailable_from_order(uuid, uuid, text) from public, anon, authenticated;

-- 1) Choosing a pharmacy yourself: the pharmacy confirms each item when accepting.
create or replace function public.order_item_unavailable_sync()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_o public.orders%rowtype;
begin
  select * into v_o from public.orders where id = new.order_id;
  -- Orders made from a "nearest pharmacy" request were already handled when the pharmacy made its offer.
  if v_o.request_id is null then
    perform public.mark_inventory_unavailable_from_order(v_o.pharmacy_id, new.product_id, '/pharmacy/inventory');
  end if;
  return null;
end; $$;
revoke execute on function public.order_item_unavailable_sync() from public, anon, authenticated;

drop trigger if exists t_order_item_unavailable on public.order_items;
create trigger t_order_item_unavailable after update of is_available_confirmed on public.order_items
  for each row when (new.is_available_confirmed is false and old.is_available_confirmed is distinct from false)
  execute function public.order_item_unavailable_sync();

-- 2) "Nearest pharmacy" request: the pharmacy marks items in its offer.
create or replace function public.request_offer_unavailable_sync()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_off jsonb; v_product uuid;
begin
  for v_off in select e from jsonb_array_elements(new.offer_items) e
               where coalesce((e->>'is_available')::boolean, false) = false loop
    select product_id into v_product from public.order_request_items
     where id = (v_off->>'item_id')::uuid and request_id = new.id;
    if v_product is not null then
      perform public.mark_inventory_unavailable_from_order(new.offer_pharmacy_id, v_product, '/pharmacy/inventory');
    end if;
  end loop;
  return null;
end; $$;
revoke execute on function public.request_offer_unavailable_sync() from public, anon, authenticated;

drop trigger if exists t_request_offer_unavailable on public.order_requests;
create trigger t_request_offer_unavailable after update of offer_items on public.order_requests
  for each row when (new.status = 'offered' and new.offer_pharmacy_id is not null and new.offer_items is not null
                     and old.offer_items is distinct from new.offer_items)
  execute function public.request_offer_unavailable_sync();
commit;
