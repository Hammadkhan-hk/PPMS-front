-- Module 8: Lubricants (sold in whole packs)
-- Stock is always adjustments + deliveries - sales, per site. No stored total to drift.

create table public.lubricant_deliveries (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  site_id         uuid not null,
  shift_id        uuid not null,
  product_id      uuid not null,
  supplier_id     uuid not null,
  received_on     date not null,
  packs           integer not null check (packs > 0),
  order_number    text not null default '',
  delivery_reference text not null check (btrim(delivery_reference) <> ''),
  notes           text not null default '',
  status          text not null default 'posted' check (status in ('posted', 'void')),
  void_reason     text,
  voided_at       timestamptz,
  voided_by       uuid references public.profiles (id),
  created_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  foreign key (organization_id, site_id) references public.sites (organization_id, id),
  foreign key (site_id, shift_id) references public.shifts (site_id, id),
  foreign key (organization_id, product_id)  references public.products (organization_id, id),
  foreign key (organization_id, supplier_id) references public.suppliers (organization_id, id)
);
create index lubricant_deliveries_organization_site_idx on public.lubricant_deliveries (organization_id, site_id);
create index lubricant_deliveries_shift_idx on public.lubricant_deliveries (shift_id);
create index lubricant_deliveries_product_idx on public.lubricant_deliveries (product_id, site_id);
create index lubricant_deliveries_supplier_idx on public.lubricant_deliveries (supplier_id);

alter table public.supplier_bills add foreign key (lubricant_delivery_id) references public.lubricant_deliveries (id);

create table public.lubricant_sales (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  site_id         uuid not null,
  shift_id        uuid not null,
  product_id      uuid not null,
  packs           integer not null check (packs > 0),
  rate            numeric(12,4) not null check (rate >= 0),
  amount          numeric(20,7) generated always as (packs * rate) stored,
  method          text not null default 'Cash',
  account_id      uuid,
  customer_id     uuid,
  notes           text not null default '',
  status          text not null default 'posted' check (status in ('posted', 'void')),
  void_reason     text,
  voided_at       timestamptz,
  voided_by       uuid references public.profiles (id),
  created_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  foreign key (organization_id, site_id) references public.sites (organization_id, id),
  foreign key (site_id, shift_id) references public.shifts (site_id, id),
  foreign key (organization_id, product_id) references public.products (organization_id, id),
  foreign key (site_id, account_id)  references public.accounts (site_id, id),
  foreign key (site_id, customer_id) references public.customers (site_id, id),
  -- Paid into an account, or owed by a customer. Never both, never neither.
  constraint lubricant_sales_paid_or_owed check (num_nonnulls(account_id, customer_id) = 1)
);
create index lubricant_sales_organization_site_idx on public.lubricant_sales (organization_id, site_id);
create index lubricant_sales_shift_idx on public.lubricant_sales (shift_id);
create index lubricant_sales_product_idx on public.lubricant_sales (product_id, site_id);
create index lubricant_sales_account_idx on public.lubricant_sales (account_id);
create index lubricant_sales_customer_idx on public.lubricant_sales (customer_id);

-- Opening stock and corrections, each with a reason.
create table public.lubricant_adjustments (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  site_id         uuid not null,
  product_id      uuid not null,
  packs           integer not null check (packs <> 0),
  kind            text not null check (kind in ('opening', 'correction')),
  reason          text not null check (btrim(reason) <> ''),
  created_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  foreign key (organization_id, site_id) references public.sites (organization_id, id),
  foreign key (organization_id, product_id) references public.products (organization_id, id)
);
create unique index lubricant_adjustments_one_opening on public.lubricant_adjustments (site_id, product_id) where kind = 'opening';
create index lubricant_adjustments_organization_site_idx on public.lubricant_adjustments (organization_id, site_id);
create index lubricant_adjustments_product_idx on public.lubricant_adjustments (product_id, site_id);
