-- Pharma Link: helper functions, guards, audit, and Row Level Security.
-- Isolation rule: a pharmacy user can only read/write rows whose pharmacy_id
-- is in their own active pharmacy_staff memberships. Enforced here, in the DB.

-- ───────────── Role helpers ─────────────
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.platform_admins a
    join public.profiles p on p.id = a.user_id
    where a.user_id = auth.uid() and p.is_active
  );
$$;

create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.platform_admins a
    join public.profiles p on p.id = a.user_id
    where a.user_id = auth.uid() and a.role = 'super_admin' and p.is_active
  );
$$;

create or replace function public.is_pharmacy_member(p_pharmacy uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.pharmacy_staff s
    join public.profiles p on p.id = s.user_id
    where s.pharmacy_id = p_pharmacy and s.user_id = auth.uid() and s.is_active and p.is_active
  );
$$;

create or replace function public.is_pharmacy_manager(p_pharmacy uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.pharmacy_staff s
    join public.profiles p on p.id = s.user_id
    where s.pharmacy_id = p_pharmacy and s.user_id = auth.uid() and s.is_active and p.is_active
      and s.role in ('owner', 'manager')
  );
$$;

create or replace function public.my_pharmacy_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select s.pharmacy_id from public.pharmacy_staff s
  join public.profiles p on p.id = s.user_id
  where s.user_id = auth.uid() and s.is_active and p.is_active;
$$;

-- What the signed-in user is, for routing in the web app.
create or replace function public.my_roles()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', auth.uid(),
    'is_active', coalesce((select is_active from public.profiles where id = auth.uid()), false),
    'admin_role', (select role from public.platform_admins where user_id = auth.uid()),
    'pharmacies', coalesce((
      select jsonb_agg(jsonb_build_object('id', ph.id, 'name_ar', ph.name_ar, 'role', s.role, 'status', ph.status))
      from public.pharmacy_staff s join public.pharmacies ph on ph.id = s.pharmacy_id
      where s.user_id = auth.uid() and s.is_active
    ), '[]'::jsonb)
  );
$$;

-- ───────────── updated_at ─────────────
create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end; $$;

create trigger t_profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();
create trigger t_pharmacies_touch before update on public.pharmacies for each row execute function public.touch_updated_at();
create trigger t_products_touch before update on public.products for each row execute function public.touch_updated_at();
create trigger t_orders_touch before update on public.orders for each row execute function public.touch_updated_at();
create trigger t_complaints_touch before update on public.complaints for each row execute function public.touch_updated_at();
create trigger t_subs_touch before update on public.pharmacy_subscriptions for each row execute function public.touch_updated_at();

-- ───────────── New auth user → profile ─────────────
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, phone, email, full_name)
  values (
    new.id,
    case when new.phone is not null and new.phone <> '' then '+' || ltrim(new.phone, '+') end,
    new.email,
    nullif(trim(new.raw_user_meta_data->>'full_name'), '')
  )
  on conflict (id) do nothing;
  return new;
end; $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────────── Guards: columns only admins may change ─────────────
create or replace function public.guard_profile_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not public.is_admin() then
    if new.is_active is distinct from old.is_active
       or new.suspended_reason is distinct from old.suspended_reason
       or new.id is distinct from old.id then
      raise exception 'not allowed' using errcode = '42501';
    end if;
  end if;
  return new;
end; $$;
create trigger t_profiles_guard before update on public.profiles for each row execute function public.guard_profile_update();

create or replace function public.guard_pharmacy_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not public.is_super_admin() and current_user not in ('postgres', 'service_role', 'supabase_admin') then
    if new.status is distinct from old.status
       or new.status_reason is distinct from old.status_reason
       or new.rating_avg is distinct from old.rating_avg
       or new.rating_count is distinct from old.rating_count
       or new.is_demo is distinct from old.is_demo
       or new.approved_at is distinct from old.approved_at
       or new.license_number is distinct from old.license_number
       or new.area_id is distinct from old.area_id then
      raise exception 'only the platform admin can change this field' using errcode = '42501';
    end if;
  end if;
  return new;
end; $$;
create trigger t_pharmacies_guard before update on public.pharmacies for each row execute function public.guard_pharmacy_update();

-- Staff: only an owner may grant/revoke the owner role.
create or replace function public.guard_staff_change()
returns trigger language plpgsql set search_path = '' as $$
declare v_is_owner boolean;
begin
  if public.is_super_admin() or current_user in ('postgres', 'service_role', 'supabase_admin') then
    return coalesce(new, old);
  end if;
  select exists (select 1 from public.pharmacy_staff
                 where pharmacy_id = coalesce(new.pharmacy_id, old.pharmacy_id)
                   and user_id = auth.uid() and role = 'owner' and is_active)
    into v_is_owner;
  if (tg_op <> 'INSERT' and old.role = 'owner' and not v_is_owner)
     or (tg_op <> 'DELETE' and new.role = 'owner' and not v_is_owner) then
    raise exception 'only the pharmacy owner can manage owners' using errcode = '42501';
  end if;
  if tg_op <> 'INSERT' and old.user_id = auth.uid() and old.role = 'owner' then
    raise exception 'owners cannot remove or demote themselves' using errcode = '42501';
  end if;
  return coalesce(new, old);
end; $$;
create trigger t_staff_guard before insert or update or delete on public.pharmacy_staff
  for each row execute function public.guard_staff_change();

-- ───────────── Inventory: stamp + log every change ─────────────
create or replace function public.inventory_stamp()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- Real users always get the server time. Only service-role scripts (demo seed) may set a past time.
  if auth.uid() is not null or current_user not in ('service_role', 'postgres') then
    new.last_updated_at := now();
  end if;
  new.last_updated_by := coalesce(auth.uid(), new.last_updated_by);
  return new;
end; $$;
create trigger t_inventory_stamp before insert or update on public.pharmacy_inventory
  for each row execute function public.inventory_stamp();

create or replace function public.inventory_log()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.inventory_updates (inventory_id, pharmacy_id, product_id, price, quantity, is_available, change_type, updated_by)
    values (new.id, new.pharmacy_id, new.product_id, new.price, new.quantity, new.is_available, 'created', new.last_updated_by);
  elsif tg_op = 'UPDATE' then
    insert into public.inventory_updates (inventory_id, pharmacy_id, product_id, old_price, price, old_quantity, quantity,
                                          old_available, is_available, change_type, updated_by)
    values (new.id, new.pharmacy_id, new.product_id, old.price, new.price, old.quantity, new.quantity,
            old.is_available, new.is_available,
            case when new.price = old.price and new.quantity is not distinct from old.quantity
                      and new.is_available = old.is_available then 'confirmed' else 'updated' end,
            new.last_updated_by);
  else
    insert into public.inventory_updates (inventory_id, pharmacy_id, product_id, old_price, old_quantity, old_available, change_type, updated_by)
    values (null, old.pharmacy_id, old.product_id, old.price, old.quantity, old.is_available, 'removed', auth.uid());
  end if;
  return null;
end; $$;
create trigger t_inventory_log after insert or update or delete on public.pharmacy_inventory
  for each row execute function public.inventory_log();

-- ───────────── Generic audit log ─────────────
create or replace function public.audit_trigger()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_id text;
begin
  v_id := coalesce(to_jsonb(new)->>'id', to_jsonb(old)->>'id', to_jsonb(new)->>'user_id', to_jsonb(old)->>'user_id',
                   to_jsonb(new)->>'pharmacy_id', to_jsonb(old)->>'pharmacy_id');
  insert into public.audit_logs (actor_id, action, table_name, record_id, old_data, new_data)
  values (auth.uid(), tg_op, tg_table_name, v_id,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return null;
end; $$;

do $$
declare t text;
begin
  foreach t in array array['pharmacies','pharmacy_staff','pharmacy_service_areas','products','categories','areas',
                           'platform_admins','pharmacy_subscriptions','subscription_payments','subscription_plans',
                           'promotions','complaints']
  loop
    execute format('create trigger t_audit after insert or update or delete on public.%I for each row execute function public.audit_trigger()', t);
  end loop;
end $$;

-- Profiles: audit only admin-relevant changes (suspension).
create or replace function public.audit_profile_status()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.is_active is distinct from old.is_active then
    insert into public.audit_logs (actor_id, action, table_name, record_id, old_data, new_data)
    values (auth.uid(), case when new.is_active then 'ACTIVATE' else 'SUSPEND' end, 'profiles', new.id::text,
            jsonb_build_object('is_active', old.is_active),
            jsonb_build_object('is_active', new.is_active, 'reason', new.suspended_reason));
  end if;
  return null;
end; $$;
create trigger t_profiles_audit after update on public.profiles for each row execute function public.audit_profile_status();

-- ───────────── Enable RLS everywhere ─────────────
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Geography: public read, super admin write
create policy geo_read on public.governorates for select using (true);
create policy geo_write on public.governorates for all using (public.is_super_admin()) with check (public.is_super_admin());
create policy city_read on public.cities for select using (true);
create policy city_write on public.cities for all using (public.is_super_admin()) with check (public.is_super_admin());
create policy area_read on public.areas for select using (true);
create policy area_write on public.areas for all using (public.is_super_admin()) with check (public.is_super_admin());

-- Profiles
create policy profile_self_read on public.profiles for select using (id = auth.uid() or public.is_admin());
create policy profile_staff_read on public.profiles for select using (
  exists (select 1 from public.pharmacy_staff s
          where s.user_id = profiles.id and public.is_pharmacy_manager(s.pharmacy_id))
);
create policy profile_self_update on public.profiles for update using (id = auth.uid() or public.is_super_admin() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- Platform admins
create policy admins_read on public.platform_admins for select using (user_id = auth.uid() or public.is_admin());
create policy admins_write on public.platform_admins for all using (public.is_super_admin()) with check (public.is_super_admin());

-- Customer addresses
create policy addr_own on public.customer_addresses for all using (customer_id = auth.uid()) with check (customer_id = auth.uid());
create policy addr_admin_read on public.customer_addresses for select using (public.is_admin());

-- Pharmacies: active ones are public; members and admins see their/all rows.
create policy pharmacy_public_read on public.pharmacies for select using (status = 'active');
create policy pharmacy_member_read on public.pharmacies for select using (public.is_pharmacy_member(id) or public.is_admin());
create policy pharmacy_manager_update on public.pharmacies for update
  using (public.is_pharmacy_manager(id) or public.is_super_admin())
  with check (public.is_pharmacy_manager(id) or public.is_super_admin());
create policy pharmacy_admin_insert on public.pharmacies for insert with check (public.is_super_admin());
create policy pharmacy_admin_delete on public.pharmacies for delete using (public.is_super_admin());

-- Pharmacy staff
create policy staff_read on public.pharmacy_staff for select using (public.is_pharmacy_member(pharmacy_id) or public.is_admin());
create policy staff_write on public.pharmacy_staff for all
  using (public.is_pharmacy_manager(pharmacy_id) or public.is_super_admin())
  with check (public.is_pharmacy_manager(pharmacy_id) or public.is_super_admin());

-- Service areas: public read (customers need delivery coverage), managers write
create policy svc_read on public.pharmacy_service_areas for select using (true);
create policy svc_write on public.pharmacy_service_areas for all
  using (public.is_pharmacy_manager(pharmacy_id) or public.is_super_admin())
  with check (public.is_pharmacy_manager(pharmacy_id) or public.is_super_admin());

-- Catalog
create policy cat_read on public.categories for select using (true);
create policy cat_write on public.categories for all using (public.is_super_admin()) with check (public.is_super_admin());

create policy product_read on public.products for select using (
  (status = 'approved' and is_active)
  or public.is_admin()
  or (suggested_by_pharmacy is not null and public.is_pharmacy_member(suggested_by_pharmacy))
);
create policy product_suggest on public.products for insert with check (
  public.is_super_admin()
  or (status = 'pending' and suggested_by_pharmacy is not null and public.is_pharmacy_member(suggested_by_pharmacy)
      and created_by = auth.uid() and not is_demo)
);
create policy product_admin_update on public.products for update using (public.is_super_admin()) with check (public.is_super_admin());
create policy product_admin_delete on public.products for delete using (public.is_super_admin());

-- Inventory: strictly private to the pharmacy. Customers use get_product_offers().
create policy inv_member_all on public.pharmacy_inventory for all
  using (public.is_pharmacy_member(pharmacy_id))
  with check (public.is_pharmacy_member(pharmacy_id));
create policy inv_admin_read on public.pharmacy_inventory for select using (public.is_admin());

create policy invlog_read on public.inventory_updates for select using (public.is_pharmacy_member(pharmacy_id) or public.is_admin());

-- Orders: read only; all writes go through place_order() / set_order_status()
create policy orders_read on public.orders for select using (
  customer_id = auth.uid() or public.is_pharmacy_member(pharmacy_id) or public.is_admin()
);
create policy order_items_read on public.order_items for select using (
  exists (select 1 from public.orders o where o.id = order_items.order_id)
);
create policy order_hist_read on public.order_status_history for select using (
  exists (select 1 from public.orders o where o.id = order_status_history.order_id)
);
create policy reviews_read on public.order_reviews for select using (true);

-- Complaints
create policy complaints_own on public.complaints for select using (customer_id = auth.uid() or public.is_admin());
create policy complaints_insert on public.complaints for insert with check (
  customer_id = auth.uid() and status = 'open' and admin_notes is null and handled_by is null
  and (order_id is null or exists (select 1 from public.orders o where o.id = order_id and o.customer_id = auth.uid()))
);
create policy complaints_admin_update on public.complaints for update using (public.is_admin()) with check (public.is_admin());

-- Notifications
create policy notif_own_read on public.notifications for select using (user_id = auth.uid());
create policy notif_own_update on public.notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy notif_own_delete on public.notifications for delete using (user_id = auth.uid());
create policy push_own on public.push_subscriptions for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Plans & subscriptions
create policy plans_read on public.subscription_plans for select using (is_active or public.is_admin());
create policy plans_write on public.subscription_plans for all using (public.is_super_admin()) with check (public.is_super_admin());
create policy subs_read on public.pharmacy_subscriptions for select using (public.is_pharmacy_manager(pharmacy_id) or public.is_admin());
create policy subs_write on public.pharmacy_subscriptions for all using (public.is_super_admin()) with check (public.is_super_admin());
create policy pay_read on public.subscription_payments for select using (public.is_pharmacy_manager(pharmacy_id) or public.is_admin());
create policy pay_write on public.subscription_payments for all using (public.is_super_admin()) with check (public.is_super_admin());

-- Promotions: live ones are public
create policy promo_public on public.promotions for select using (
  status = 'active' and compliance_reviewed and now() between starts_at and ends_at
);
create policy promo_admin on public.promotions for all using (public.is_super_admin()) with check (public.is_super_admin());
create policy promo_admin_read on public.promotions for select using (public.is_admin());

-- Audit
create policy audit_read on public.audit_logs for select using (public.is_admin());

-- Prescription / controlled products may never be promoted.
create or replace function public.guard_promotion()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.product_id is not null and exists (
    select 1 from public.products where id = new.product_id and regulatory_class in ('prescription', 'controlled')
  ) then
    raise exception 'prescription and controlled products cannot be promoted' using errcode = '22023';
  end if;
  return new;
end; $$;
create trigger t_promo_guard before insert or update on public.promotions for each row execute function public.guard_promotion();
