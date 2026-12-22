-- Module 9: Non-fuel income (car wash, ATM, mart and other rented facilities)

create table public.facilities (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  site_id         uuid not null,
  name            text not null check (btrim(name) <> ''),
  type            text not null default '',
  -- No tenant means vacant.
  tenant_name     text not null default '',
  monthly_rent    numeric(20,7) not null default 0 check (monthly_rent >= 0),
  agreement_start date,
  agreement_end   date,
  rent_due_day    smallint not null default 1 check (rent_due_day between 1 and 31),
  notes           text not null default '',
  status          text not null default 'active' check (status in ('active', 'inactive')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  foreign key (organization_id, site_id) references public.sites (organization_id, id),
  check (agreement_end >= agreement_start),
  unique (site_id, id)
);
create index facilities_organization_site_idx on public.facilities (organization_id, site_id);

create table public.rent_bills (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  site_id         uuid not null,
  shift_id        uuid not null,
  facility_id     uuid not null,
  -- First day of the month being billed.
  period          date not null check (extract(day from period) = 1),
  amount          numeric(20,7) not null check (amount > 0),
  due_on          date,
  notes           text not null default '',
  status          text not null default 'posted' check (status in ('posted', 'void')),
  void_reason     text,
  voided_at       timestamptz,
  voided_by       uuid references public.profiles (id),
  created_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  foreign key (organization_id, site_id) references public.sites (organization_id, id),
  foreign key (site_id, shift_id)    references public.shifts (site_id, id),
  foreign key (site_id, facility_id) references public.facilities (site_id, id),
  unique (site_id, id)
);
create unique index rent_bills_one_per_month on public.rent_bills (facility_id, period) where status = 'posted';
create index rent_bills_organization_site_idx on public.rent_bills (organization_id, site_id);
create index rent_bills_shift_idx on public.rent_bills (shift_id);

create table public.rent_payments (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  site_id         uuid not null,
  shift_id        uuid not null,
  rent_bill_id    uuid not null,
  account_id      uuid not null,
  amount          numeric(20,7) not null check (amount > 0),
  notes           text not null default '',
  status          text not null default 'posted' check (status in ('posted', 'void')),
  void_reason     text,
  voided_at       timestamptz,
  voided_by       uuid references public.profiles (id),
  created_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  foreign key (organization_id, site_id) references public.sites (organization_id, id),
  foreign key (site_id, shift_id)     references public.shifts (site_id, id),
  foreign key (site_id, rent_bill_id) references public.rent_bills (site_id, id),
  foreign key (site_id, account_id)   references public.accounts (site_id, id)
);
create index rent_payments_organization_site_idx on public.rent_payments (organization_id, site_id);
create index rent_payments_shift_idx on public.rent_payments (shift_id);
create index rent_payments_bill_idx on public.rent_payments (rent_bill_id);
create index rent_payments_account_idx on public.rent_payments (account_id);
