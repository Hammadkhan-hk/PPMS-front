-- Module 6: Suppliers and fuel receiving
-- A delivery changes stock only. What it cost is a supplier bill, in module 7, so nothing is counted twice.

create table public.suppliers (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  name            text not null check (btrim(name) <> ''),
  phone           text not null default '',
  notes           text not null default '',
  status          text not null default 'active' check (status in ('active', 'inactive')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  unique (organization_id, id)
);
create unique index suppliers_name_key on public.suppliers (organization_id, lower(name));

create table public.fuel_deliveries (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  site_id         uuid not null,
  shift_id        uuid not null,
  tank_id         uuid not null,
  product_id      uuid not null,
  supplier_id     uuid,
  received_on     date not null,
  vehicle_number  text not null default '',
  order_number    text not null default '',
  invoice_number  text not null default '',
  delivery_reference text not null default '',
  arrival_time    time,
  dip_time        time,
  product_litres  numeric(14,3) check (product_litres > 0),
  ordered_litres  numeric(14,3) check (ordered_litres > 0),
  required_dip_mm numeric(10,3) check (required_dip_mm > 0),
  actual_dip_mm   numeric(10,3) check (actual_dip_mm >= 0),
  received_litres numeric(14,3) not null check (received_litres >= 0),
  shortage_litres numeric(14,3) generated always as (received_litres - ordered_litres) stored,
  -- Added with its bill from the Transactions screen, where only the litres are asked for.
  without_dip     boolean not null default false,
  notes           text not null default '',
  status          text not null default 'posted' check (status in ('posted', 'void')),
  void_reason     text,
  voided_at       timestamptz,
  voided_by       uuid references public.profiles (id),
  created_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  foreign key (organization_id, site_id) references public.sites (organization_id, id),
  foreign key (site_id, shift_id) references public.shifts (site_id, id),
  foreign key (site_id, tank_id, product_id) references public.tanks (site_id, id, product_id),
  foreign key (organization_id, supplier_id) references public.suppliers (organization_id, id),
  constraint fuel_deliveries_complete check (without_dip or (
    btrim(vehicle_number) <> '' and btrim(order_number) <> '' and btrim(invoice_number) <> ''
    and arrival_time is not null and dip_time is not null and ordered_litres is not null
    and product_litres is not null and required_dip_mm is not null and actual_dip_mm is not null
    -- Received = product quantity / required dip x actual dip
    and abs(received_litres - product_litres * actual_dip_mm / required_dip_mm) <= 0.001
  ))
);
create index fuel_deliveries_organization_site_idx on public.fuel_deliveries (organization_id, site_id);
create index fuel_deliveries_shift_idx on public.fuel_deliveries (shift_id);
create index fuel_deliveries_tank_idx on public.fuel_deliveries (tank_id);
create index fuel_deliveries_product_idx on public.fuel_deliveries (product_id);
create index fuel_deliveries_supplier_idx on public.fuel_deliveries (supplier_id);
