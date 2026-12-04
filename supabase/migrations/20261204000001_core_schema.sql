-- Pharma Link: core schema
-- One database for the customer app, pharmacy dashboard and admin console.
-- Every pharmacy-owned row carries pharmacy_id; RLS (next migration) enforces isolation.

create extension if not exists pg_trgm with schema extensions;
create extension if not exists unaccent with schema extensions;

-- ───────────── Enums ─────────────
create type public.pharmacy_status as enum ('pending', 'active', 'suspended', 'rejected');
create type public.staff_role as enum ('owner', 'manager', 'staff');
create type public.admin_role as enum ('super_admin', 'support');
create type public.order_status as enum (
  'pending', 'accepted', 'rejected', 'preparing',
  'ready_for_pickup', 'out_for_delivery', 'delivered', 'cancelled'
);
create type public.fulfillment_type as enum ('pickup', 'delivery');
create type public.delivery_method as enum ('own_staff', 'contracted_company', 'other');
create type public.regulatory_class as enum (
  'otc', 'prescription', 'controlled', 'supplement', 'cosmetic', 'medical_device', 'other'
);
create type public.product_status as enum ('approved', 'pending', 'rejected');
create type public.subscription_status as enum ('trial', 'active', 'past_due', 'expired', 'cancelled');
create type public.payment_status as enum ('paid', 'pending', 'overdue', 'waived');
create type public.complaint_status as enum ('open', 'in_review', 'resolved', 'closed');
create type public.promotion_type as enum ('sponsored_pharmacy', 'featured_product', 'banner');
create type public.promotion_status as enum ('draft', 'approved', 'active', 'ended', 'rejected');

-- ───────────── Geography (expansion = data, not code) ─────────────
create table public.governorates (
  id          smallint generated always as identity primary key,
  name_ar     text not null unique,
  name_en     text,
  created_at  timestamptz not null default now()
);

create table public.cities (
  id              integer generated always as identity primary key,
  governorate_id  smallint not null references public.governorates(id),
  name_ar         text not null,
  name_en         text,
  created_at      timestamptz not null default now(),
  unique (governorate_id, name_ar)
);

create table public.areas (
  id          integer generated always as identity primary key,
  city_id     integer not null references public.cities(id),
  name_ar     text not null,
  name_en     text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (city_id, name_ar)
);

-- ───────────── People ─────────────
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text,
  phone       text,
  email       text,
  default_area_id integer references public.areas(id),
  is_active   boolean not null default true,
  suspended_reason text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint full_name_len check (full_name is null or char_length(full_name) between 2 and 100)
);

create table public.platform_admins (
  user_id     uuid primary key references public.profiles(id) on delete cascade,
  role        public.admin_role not null default 'support',
  created_at  timestamptz not null default now()
);

create table public.customer_addresses (
  id            uuid primary key default gen_random_uuid(),
  customer_id   uuid not null references public.profiles(id) on delete cascade,
  label         text not null default 'المنزل',
  area_id       integer not null references public.areas(id),
  address_line  text not null check (char_length(address_line) between 5 and 300),
  building      text,
  floor         text,
  apartment     text,
  landmark      text,
  lat           double precision,
  lng           double precision,
  is_default    boolean not null default false,
  created_at    timestamptz not null default now()
);
create index on public.customer_addresses (customer_id);

-- ───────────── Pharmacies (tenant root) ─────────────
create table public.pharmacies (
  id                  uuid primary key default gen_random_uuid(),
  name_ar             text not null check (char_length(name_ar) between 2 and 120),
  name_en             text,
  license_number      text,
  logo_url            text,
  phone               text not null,
  whatsapp            text,
  email               text,
  area_id             integer not null references public.areas(id),
  address_line        text not null,
  lat                 double precision,
  lng                 double precision,
  status              public.pharmacy_status not null default 'pending',
  status_reason       text,
  -- {"sat":{"open":"09:00","close":"23:00"}, ... } ; null day = closed
  working_hours       jsonb not null default '{}'::jsonb,
  is_24h              boolean not null default false,
  pickup_enabled      boolean not null default true,
  delivery_enabled    boolean not null default false,
  delivery_fee        numeric(10,2) not null default 0 check (delivery_fee >= 0),
  free_delivery_min   numeric(10,2) check (free_delivery_min is null or free_delivery_min >= 0),
  delivery_eta_min    integer not null default 45 check (delivery_eta_min between 5 and 1440),
  delivery_methods    public.delivery_method[] not null default '{}',
  delivery_notes      text,
  rating_avg          numeric(3,2) not null default 0,
  rating_count        integer not null default 0,
  is_demo             boolean not null default false,
  created_by          uuid references public.profiles(id),
  approved_at         timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index on public.pharmacies (area_id, status);

create table public.pharmacy_staff (
  pharmacy_id  uuid not null references public.pharmacies(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  role         public.staff_role not null default 'staff',
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  primary key (pharmacy_id, user_id)
);
create index on public.pharmacy_staff (user_id);

create table public.pharmacy_service_areas (
  pharmacy_id   uuid not null references public.pharmacies(id) on delete cascade,
  area_id       integer not null references public.areas(id),
  delivery_fee  numeric(10,2) check (delivery_fee is null or delivery_fee >= 0),
  eta_min       integer check (eta_min is null or eta_min between 5 and 1440),
  primary key (pharmacy_id, area_id)
);

-- ───────────── Catalog ─────────────
create table public.categories (
  id          integer generated always as identity primary key,
  parent_id   integer references public.categories(id),
  name_ar     text not null,
  name_en     text,
  icon        text,
  sort        integer not null default 0,
  is_active   boolean not null default true
);

create table public.products (
  id                  uuid primary key default gen_random_uuid(),
  name_ar             text not null check (char_length(name_ar) between 2 and 200),
  name_en             text,
  brand               text,
  manufacturer        text,
  barcode             text unique,
  active_ingredient   text,
  strength            text,         -- e.g. "500 mg", "250 mg/5 ml"
  dosage_form         text,         -- e.g. "أقراص", "شراب"
  pack_size           text,         -- e.g. "20 قرص", "100 مل"
  category_id         integer references public.categories(id),
  image_url           text,
  regulatory_class    public.regulatory_class not null default 'otc',
  status              public.product_status not null default 'approved',
  is_active           boolean not null default true,
  is_demo             boolean not null default false,
  suggested_by_pharmacy uuid references public.pharmacies(id),
  created_by          uuid references public.profiles(id),
  search_text         text generated always as (
    lower(coalesce(name_ar,'') || ' ' || coalesce(name_en,'') || ' ' || coalesce(brand,'') || ' ' ||
          coalesce(active_ingredient,'') || ' ' || coalesce(barcode,''))
  ) stored,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index products_search_trgm on public.products using gin (search_text extensions.gin_trgm_ops);
create index on public.products (category_id) where status = 'approved' and is_active;

-- ───────────── Inventory (private per pharmacy) ─────────────
create table public.pharmacy_inventory (
  id               uuid primary key default gen_random_uuid(),
  pharmacy_id      uuid not null references public.pharmacies(id) on delete cascade,
  product_id       uuid not null references public.products(id),
  price            numeric(10,2) not null check (price > 0 and price < 1000000),
  quantity         integer check (quantity is null or quantity >= 0),
  is_available     boolean not null default true,
  last_updated_at  timestamptz not null default now(),
  last_updated_by  uuid references public.profiles(id),
  created_at       timestamptz not null default now(),
  unique (pharmacy_id, product_id)
);
create index on public.pharmacy_inventory (product_id) where is_available;

create table public.inventory_updates (
  id            bigint generated always as identity primary key,
  inventory_id  uuid references public.pharmacy_inventory(id) on delete set null,
  pharmacy_id   uuid not null references public.pharmacies(id) on delete cascade,
  product_id    uuid not null references public.products(id),
  old_price     numeric(10,2),
  price         numeric(10,2),
  old_quantity  integer,
  quantity      integer,
  old_available boolean,
  is_available  boolean,
  change_type   text not null, -- created | updated | confirmed | removed
  updated_by    uuid references public.profiles(id),
  created_at    timestamptz not null default now()
);
create index on public.inventory_updates (pharmacy_id, created_at desc);

-- ───────────── Orders ─────────────
create sequence public.order_number_seq start 1001;

create table public.orders (
  id                    uuid primary key default gen_random_uuid(),
  order_number          text not null unique default ('PL-' || nextval('public.order_number_seq')),
  customer_id           uuid not null references public.profiles(id),
  pharmacy_id           uuid not null references public.pharmacies(id),
  area_id               integer references public.areas(id),
  fulfillment           public.fulfillment_type not null,
  status                public.order_status not null default 'pending',
  customer_name         text not null,
  customer_phone        text not null,
  delivery_address      jsonb,       -- snapshot of address at order time
  subtotal_estimated    numeric(10,2) not null,
  subtotal_confirmed    numeric(10,2),
  delivery_fee          numeric(10,2) not null default 0,
  total_estimated       numeric(10,2) not null,
  total_confirmed       numeric(10,2),
  delivery_method       public.delivery_method,
  delivery_eta_min      integer,
  customer_note         text check (customer_note is null or char_length(customer_note) <= 500),
  pharmacy_note         text,
  rejection_reason      text,
  cancellation_reason   text,
  cancelled_by          text,        -- customer | pharmacy | admin
  replaces_order_id     uuid references public.orders(id),
  is_demo               boolean not null default false,
  created_at            timestamptz not null default now(),
  accepted_at           timestamptz,
  responded_at          timestamptz,   -- first accept/reject: response time
  completed_at          timestamptz,
  updated_at            timestamptz not null default now(),
  constraint delivery_needs_address check (fulfillment = 'pickup' or delivery_address is not null)
);
create index on public.orders (pharmacy_id, status, created_at desc);
create index on public.orders (customer_id, created_at desc);
create index on public.orders (created_at desc);

create table public.order_items (
  id                      uuid primary key default gen_random_uuid(),
  order_id                uuid not null references public.orders(id) on delete cascade,
  product_id              uuid not null references public.products(id),
  product_snapshot        jsonb not null,   -- name, strength, form, pack at order time
  quantity                integer not null check (quantity between 1 and 100),
  unit_price_estimated    numeric(10,2) not null,
  unit_price_confirmed    numeric(10,2),
  is_available_confirmed  boolean,
  inventory_updated_at    timestamptz       -- freshness of the price the customer saw
);
create index on public.order_items (order_id);
create index on public.order_items (product_id);

create table public.order_status_history (
  id           bigint generated always as identity primary key,
  order_id     uuid not null references public.orders(id) on delete cascade,
  from_status  public.order_status,
  to_status    public.order_status not null,
  actor_id     uuid references public.profiles(id),
  actor_role   text not null,  -- customer | pharmacy | admin | system
  note         text,
  created_at   timestamptz not null default now()
);
create index on public.order_status_history (order_id, created_at);

create table public.order_reviews (
  order_id     uuid primary key references public.orders(id) on delete cascade,
  customer_id  uuid not null references public.profiles(id),
  pharmacy_id  uuid not null references public.pharmacies(id),
  rating       smallint not null check (rating between 1 and 5),
  comment      text check (comment is null or char_length(comment) <= 1000),
  created_at   timestamptz not null default now()
);
create index on public.order_reviews (pharmacy_id);

-- ───────────── Support ─────────────
create table public.complaints (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references public.profiles(id),
  order_id     uuid references public.orders(id),
  pharmacy_id  uuid references public.pharmacies(id),
  subject      text not null check (char_length(subject) between 3 and 200),
  body         text not null check (char_length(body) between 5 and 3000),
  status       public.complaint_status not null default 'open',
  admin_notes  text,
  handled_by   uuid references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- ───────────── Notifications ─────────────
create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  title       text not null,
  body        text,
  link        text,
  is_read     boolean not null default false,
  created_at  timestamptz not null default now()
);
create index on public.notifications (user_id, created_at desc);

create table public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  created_at  timestamptz not null default now()
);

-- ───────────── Subscriptions (manual billing) ─────────────
create table public.subscription_plans (
  id             smallint generated always as identity primary key,
  code           text not null unique,
  name_ar        text not null,
  price_monthly  numeric(10,2) not null check (price_monthly >= 0),
  trial_days     integer not null default 30 check (trial_days >= 0),
  max_products   integer,
  features       jsonb not null default '[]'::jsonb,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now()
);

create table public.pharmacy_subscriptions (
  id                    uuid primary key default gen_random_uuid(),
  pharmacy_id           uuid not null references public.pharmacies(id) on delete cascade,
  plan_id               smallint not null references public.subscription_plans(id),
  status                public.subscription_status not null default 'trial',
  price_monthly         numeric(10,2) not null,
  trial_ends_at         date,
  current_period_start  date not null default current_date,
  current_period_end    date not null,
  notes                 text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
-- one live subscription per pharmacy
create unique index one_live_subscription on public.pharmacy_subscriptions (pharmacy_id)
  where status in ('trial', 'active', 'past_due');

create table public.subscription_payments (
  id               uuid primary key default gen_random_uuid(),
  subscription_id  uuid not null references public.pharmacy_subscriptions(id) on delete cascade,
  pharmacy_id      uuid not null references public.pharmacies(id) on delete cascade,
  amount           numeric(10,2) not null check (amount >= 0),
  period_start     date not null,
  period_end       date not null,
  status           public.payment_status not null default 'pending',
  method           text,          -- cash | bank_transfer | instapay | wallet | other
  reference        text,
  paid_at          timestamptz,
  recorded_by      uuid references public.profiles(id),
  created_at       timestamptz not null default now()
);

-- ───────────── Promotions ─────────────
create table public.promotions (
  id                   uuid primary key default gen_random_uuid(),
  type                 public.promotion_type not null,
  title_ar             text not null,
  body_ar              text,
  pharmacy_id          uuid references public.pharmacies(id) on delete cascade,
  product_id           uuid references public.products(id),
  area_id              integer references public.areas(id),
  starts_at            timestamptz not null,
  ends_at              timestamptz not null,
  status               public.promotion_status not null default 'draft',
  compliance_reviewed  boolean not null default false,
  compliance_note      text,
  created_by           uuid references public.profiles(id),
  created_at           timestamptz not null default now(),
  check (ends_at > starts_at),
  check (status not in ('approved', 'active') or compliance_reviewed)
);

-- ───────────── Audit ─────────────
create table public.audit_logs (
  id          bigint generated always as identity primary key,
  actor_id    uuid,
  action      text not null,     -- INSERT | UPDATE | DELETE | custom
  table_name  text not null,
  record_id   text,
  old_data    jsonb,
  new_data    jsonb,
  created_at  timestamptz not null default now()
);
create index on public.audit_logs (table_name, created_at desc);
create index on public.audit_logs (record_id);
