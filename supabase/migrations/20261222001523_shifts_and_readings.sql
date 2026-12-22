-- Module 4: Shifts and meter readings
-- The shift is the anchor for a day's work. Every posted entry points at a shift, and its date is the shift's business_date.

create table public.shifts (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  site_id         uuid not null,
  business_date   date not null,
  status          text not null default 'open' check (status in ('open', 'closed')),
  operator_name   text not null default '',
  opened_at       timestamptz not null default now(),
  closed_at       timestamptz,
  closed_by       uuid references public.profiles (id),
  reopened_at     timestamptz,
  reopened_by     uuid references public.profiles (id),
  reopen_reason   text,
  notes           text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  foreign key (organization_id, site_id) references public.sites (organization_id, id),
  check ((status = 'closed') = (closed_at is not null)),
  unique (site_id, id)
);
create unique index shifts_one_open_per_site on public.shifts (site_id) where status = 'open';
create index shifts_site_date_idx on public.shifts (site_id, business_date desc, opened_at desc);
create index shifts_organization_site_idx on public.shifts (organization_id, site_id);

create table public.shift_tank_dips (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  site_id         uuid not null,
  shift_id        uuid not null,
  tank_id         uuid not null,
  opening_litres  numeric(14,3) not null check (opening_litres >= 0),
  dip_litres      numeric(14,3) check (dip_litres >= 0),
  reason          text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  foreign key (organization_id, site_id) references public.sites (organization_id, id),
  foreign key (site_id, shift_id) references public.shifts (site_id, id),
  foreign key (site_id, tank_id)  references public.tanks (site_id, id),
  unique (shift_id, tank_id)
);
create index shift_tank_dips_organization_site_idx on public.shift_tank_dips (organization_id, site_id);
create index shift_tank_dips_tank_idx on public.shift_tank_dips (tank_id);

create table public.meter_readings (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  site_id         uuid not null,
  shift_id        uuid not null,
  nozzle_id       uuid not null,
  tank_id         uuid not null,
  product_id      uuid not null,
  -- 1 for the first rate in the shift, 2 after a price change, and so on.
  segment_no      smallint not null default 1 check (segment_no >= 1),
  opening_meter   numeric(14,3) not null check (opening_meter >= 0),
  closing_meter   numeric(14,3) not null,
  testing_litres  numeric(14,3) not null default 0 check (testing_litres >= 0),
  rate            numeric(12,4) not null check (rate >= 0),
  net_litres      numeric(14,3) generated always as (closing_meter - opening_meter - testing_litres) stored,
  amount          numeric(20,7) generated always as ((closing_meter - opening_meter - testing_litres) * rate) stored,
  is_final        boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  foreign key (organization_id, site_id) references public.sites (organization_id, id),
  foreign key (site_id, shift_id)        references public.shifts (site_id, id),
  foreign key (site_id, nozzle_id)       references public.nozzles (site_id, id),
  -- Once a tank has readings, its product can no longer change.
  foreign key (site_id, tank_id, product_id) references public.tanks (site_id, id, product_id),
  check (closing_meter >= opening_meter),
  check (testing_litres <= closing_meter - opening_meter),
  unique (shift_id, nozzle_id, segment_no),
  unique (shift_id, id)
);
create index meter_readings_organization_site_idx on public.meter_readings (organization_id, site_id);
create index meter_readings_nozzle_idx on public.meter_readings (nozzle_id);
create index meter_readings_tank_idx on public.meter_readings (tank_id);
create index meter_readings_product_idx on public.meter_readings (product_id);

-- How a shift's litres were paid for. Cash is what is left, so it is worked out, not stored.
create table public.shift_sales_splits (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  site_id         uuid not null,
  shift_id        uuid not null,
  product_id      uuid not null,
  credit_litres   numeric(14,3) not null default 0 check (credit_litres >= 0),
  card_litres     numeric(14,3) not null default 0 check (card_litres >= 0),
  -- Empty means "the same as the testing litres on the readings".
  own_use_litres  numeric(14,3) check (own_use_litres >= 0),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  foreign key (organization_id, site_id)    references public.sites (organization_id, id),
  foreign key (site_id, shift_id)           references public.shifts (site_id, id),
  foreign key (organization_id, product_id) references public.products (organization_id, id),
  unique (shift_id, product_id)
);
create index shift_sales_splits_organization_site_idx on public.shift_sales_splits (organization_id, site_id);
create index shift_sales_splits_product_idx on public.shift_sales_splits (product_id);
