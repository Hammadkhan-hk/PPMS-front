-- Module 7: Accounts and money
-- Every transaction moves money in or out of one account. Credit sales sit with the customer in module 5.

create table public.accounts (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  site_id         uuid not null,
  name            text not null check (btrim(name) <> ''),
  type            text not null check (type in ('cash', 'bank')),
  bank_name       text not null default '',
  account_number  text not null default '',
  opening_balance numeric(20,7) not null default 0,
  status          text not null default 'active' check (status in ('active', 'inactive')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  foreign key (organization_id, site_id) references public.sites (organization_id, id),
  unique (site_id, id)
);
create index accounts_organization_site_idx on public.accounts (organization_id, site_id);

create table public.transactions (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  site_id         uuid not null,
  shift_id        uuid not null,
  type            text not null check (type in ('expense', 'customer_payment', 'supplier_payment', 'fuel_collection', 'transfer', 'adjustment')),
  account_id      uuid not null,
  destination_account_id uuid,
  customer_id     uuid,
  supplier_id     uuid,
  amount          numeric(20,7) not null check (amount > 0),
  method          text not null default 'Cash',
  description     text not null default '',
  reference       text not null check (btrim(reference) <> ''),
  notes           text not null default '',
  status          text not null default 'posted' check (status in ('posted', 'void')),
  void_reason     text,
  voided_at       timestamptz,
  voided_by       uuid references public.profiles (id),
  created_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  foreign key (organization_id, site_id) references public.sites (organization_id, id),
  foreign key (site_id, shift_id)   references public.shifts (site_id, id),
  foreign key (site_id, account_id) references public.accounts (site_id, id),
  foreign key (site_id, destination_account_id) references public.accounts (site_id, id),
  foreign key (site_id, customer_id) references public.customers (site_id, id),
  foreign key (organization_id, supplier_id) references public.suppliers (organization_id, id),
  constraint transactions_customer_only_on_payment check ((type = 'customer_payment') = (customer_id is not null)),
  constraint transactions_supplier_only_on_payment check ((type = 'supplier_payment') = (supplier_id is not null)),
  constraint transactions_destination_only_on_transfer check ((type = 'transfer') = (destination_account_id is not null)),
  constraint transactions_two_accounts check (destination_account_id <> account_id)
);
create unique index transactions_reference_key on public.transactions (organization_id, lower(reference)) where status = 'posted';
create index transactions_organization_site_idx on public.transactions (organization_id, site_id);
create index transactions_shift_idx on public.transactions (shift_id, type);
create index transactions_account_idx on public.transactions (account_id);
create index transactions_destination_idx on public.transactions (destination_account_id) where destination_account_id is not null;
create index transactions_customer_idx on public.transactions (customer_id) where customer_id is not null;
create index transactions_supplier_idx on public.transactions (supplier_id) where supplier_id is not null;

-- What a delivery cost. Paid on the spot from an account, or left owing to the supplier.
create table public.supplier_bills (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  site_id         uuid not null,
  shift_id        uuid not null,
  supplier_id     uuid not null,
  fuel_delivery_id uuid references public.fuel_deliveries (id),
  lubricant_delivery_id uuid, -- linked in module 8, where that table is made
  quantity        numeric(14,3) not null check (quantity > 0),
  rate            numeric(12,4) not null check (rate > 0),
  amount          numeric(20,7) generated always as (quantity * rate) stored,
  paid_from_account_id uuid,
  reference       text not null check (btrim(reference) <> ''),
  notes           text not null default '',
  status          text not null default 'posted' check (status in ('posted', 'void')),
  void_reason     text,
  voided_at       timestamptz,
  voided_by       uuid references public.profiles (id),
  created_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  foreign key (organization_id, site_id) references public.sites (organization_id, id),
  foreign key (site_id, shift_id) references public.shifts (site_id, id),
  foreign key (site_id, paid_from_account_id) references public.accounts (site_id, id),
  foreign key (organization_id, supplier_id) references public.suppliers (organization_id, id),
  constraint supplier_bills_one_delivery check (num_nonnulls(fuel_delivery_id, lubricant_delivery_id) = 1)
);
create unique index supplier_bills_reference_key on public.supplier_bills (organization_id, lower(reference)) where status = 'posted';
create unique index supplier_bills_fuel_delivery_key on public.supplier_bills (fuel_delivery_id) where status = 'posted';
create unique index supplier_bills_lubricant_delivery_key on public.supplier_bills (lubricant_delivery_id) where status = 'posted';
create index supplier_bills_organization_site_idx on public.supplier_bills (organization_id, site_id);
create index supplier_bills_shift_idx on public.supplier_bills (shift_id);
create index supplier_bills_supplier_idx on public.supplier_bills (supplier_id);
create index supplier_bills_account_idx on public.supplier_bills (paid_from_account_id) where paid_from_account_id is not null;
