-- Module 2: Products and prices
-- One catalogue and one price per organization. products.price is always the newest row of product_prices.

create table public.products (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  category        text not null check (category in ('fuel', 'lubricant')),
  fuel_type       text check (fuel_type in ('petrol', 'diesel')),
  name            text not null check (btrim(name) <> ''),
  code            text not null check (btrim(code) <> ''),
  brand           text not null default '',
  pack_size       text not null default '',
  price           numeric(12,4) not null check (price > 0),
  notes           text not null default '',
  status          text not null default 'active' check (status in ('active', 'inactive')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  unique (organization_id, id),
  check ((category = 'fuel') = (fuel_type is not null))
);
create unique index products_code_key on public.products (organization_id, lower(code));

create table public.product_prices (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  product_id      uuid not null,
  previous_price  numeric(12,4),
  price           numeric(12,4) not null check (price > 0),
  effective_at    timestamptz not null default now(),
  reason          text not null default '',
  created_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  foreign key (organization_id, product_id) references public.products (organization_id, id)
);
create index product_prices_product_idx on public.product_prices (product_id, effective_at desc);
create index product_prices_organization_idx on public.product_prices (organization_id);
