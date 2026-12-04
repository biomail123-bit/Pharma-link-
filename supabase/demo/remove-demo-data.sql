-- Pharma Link: remove ALL demo data (accounts ending in @demo.pharmalink.test, demo phones, is_demo rows).
-- Run in Supabase SQL Editor before the real launch. Real data is not touched.
begin;
create temp table demo_users on commit drop as
  select id from auth.users where email like '%@demo.pharmalink.test' or phone in ('201000000001', '201000000002');
create temp table demo_ph on commit drop as select id from public.pharmacies where is_demo;

delete from public.complaints where customer_id in (select id from demo_users) or pharmacy_id in (select id from demo_ph);
delete from public.order_reviews where pharmacy_id in (select id from demo_ph) or customer_id in (select id from demo_users);
update public.order_requests set order_id = null where customer_id in (select id from demo_users);
delete from public.orders where is_demo or pharmacy_id in (select id from demo_ph) or customer_id in (select id from demo_users);
delete from public.order_requests where customer_id in (select id from demo_users);
delete from public.promotions where pharmacy_id in (select id from demo_ph);
delete from public.subscription_payments where pharmacy_id in (select id from demo_ph);
delete from public.pharmacy_inventory where pharmacy_id in (select id from demo_ph);
delete from public.inventory_updates where pharmacy_id in (select id from demo_ph);
delete from public.pharmacies where id in (select id from demo_ph);
delete from public.products where is_demo and not exists (select 1 from public.pharmacy_inventory i where i.product_id = products.id)
  and not exists (select 1 from public.order_items oi where oi.product_id = products.id);
delete from public.notifications where user_id in (select id from demo_users);
delete from public.platform_admins where user_id in (select id from demo_users);
delete from auth.users where id in (select id from demo_users);
commit;
-- Demo areas (مدينة نصر: الحي السابع/الثامن/العاشر) are kept; deactivate them in /admin/areas if you don't need them.
