-- Module 5: Customers and credit

create table public.customers (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  site_id         uuid not null,
  name            text not null check (btrim(name) <> ''),
  contact_name    text not null default '',
  phone           text not null default '',
  credit_limit    numeric(20,7) not null default 0 check (credit_limit >= 0),
  terms_days      integer not null default 0 check (terms_days >= 0),
  opening_balance numeric(20,7) not null default 0,
  notes           text not null default '',
  status          text not null default 'active' check (status in ('active', 'inactive')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  foreign key (organization_id, site_id) references public.sites (organization_id, id),
  unique (site_id, id)
);
create index customers_organization_site_idx on public.customers (organization_id, site_id);

create table public.customer_vehicles (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  site_id         uuid not null,
  customer_id     uuid not null,
  registration    text not null check (btrim(registration) <> ''),
  vehicle_type    text not null default '',
  driver_name     text not null default '',
  phone           text not null default '',
  status          text not null default 'active' check (status in ('active', 'inactive')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  foreign key (organization_id, site_id) references public.sites (organization_id, id),
  foreign key (site_id, customer_id) references public.customers (site_id, id),
  unique (customer_id, id)
);
create unique index customer_vehicles_registration_key on public.customer_vehicles (organization_id, lower(registration));
create index customer_vehicles_organization_site_idx on public.customer_vehicles (organization_id, site_id);

create table public.fuel_credit_sales (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  site_id         uuid not null,
  shift_id        uuid not null,
  customer_id     uuid not null,
  vehicle_id      uuid,
  meter_reading_id uuid not null,
  litres          numeric(14,3) not null check (litres > 0),
  rate            numeric(12,4) not null check (rate >= 0),
  amount          numeric(20,7) generated always as (litres * rate) stored,
  reference       text not null check (btrim(reference) <> ''),
  notes           text not null default '',
  status          text not null default 'posted' check (status in ('posted', 'void')),
  void_reason     text,
  voided_at       timestamptz,
  voided_by       uuid references public.profiles (id),
  created_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  foreign key (organization_id, site_id) references public.sites (organization_id, id),
  foreign key (site_id, shift_id)    references public.shifts (site_id, id),
  foreign key (site_id, customer_id) references public.customers (site_id, id),
  foreign key (customer_id, vehicle_id) references public.customer_vehicles (customer_id, id),
  -- The litres come off a reading from the same shift.
  foreign key (shift_id, meter_reading_id) references public.meter_readings (shift_id, id)
);
create unique index fuel_credit_sales_reference_key on public.fuel_credit_sales (organization_id, lower(reference)) where status = 'posted';
create index fuel_credit_sales_organization_site_idx on public.fuel_credit_sales (organization_id, site_id);
create index fuel_credit_sales_shift_idx on public.fuel_credit_sales (shift_id);
create index fuel_credit_sales_customer_idx on public.fuel_credit_sales (customer_id);
create index fuel_credit_sales_vehicle_idx on public.fuel_credit_sales (vehicle_id);
create index fuel_credit_sales_reading_idx on public.fuel_credit_sales (meter_reading_id);
