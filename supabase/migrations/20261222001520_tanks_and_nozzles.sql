-- Module 3: Tanks and nozzles
-- opening_* is the figure at first setup and never moves. Each shift keeps its own opening figures.

create table public.tanks (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  site_id         uuid not null,
  product_id      uuid not null,
  name            text not null check (btrim(name) <> ''),
  capacity_litres numeric(14,3) not null check (capacity_litres > 0),
  opening_litres  numeric(14,3) not null default 0 check (opening_litres >= 0),
  status          text not null default 'active' check (status in ('active', 'inactive')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  foreign key (organization_id, site_id)    references public.sites (organization_id, id),
  foreign key (organization_id, product_id) references public.products (organization_id, id),
  check (opening_litres <= capacity_litres),
  unique (site_id, id),
  unique (site_id, id, product_id)
);
create unique index tanks_name_key on public.tanks (site_id, lower(name));
create index tanks_organization_site_idx on public.tanks (organization_id, site_id);
create index tanks_product_idx on public.tanks (product_id);

create table public.nozzles (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  site_id         uuid not null,
  tank_id         uuid not null,
  product_id      uuid not null,
  name            text not null check (btrim(name) <> ''),
  opening_meter   numeric(14,3) not null default 0 check (opening_meter >= 0),
  status          text not null default 'active' check (status in ('active', 'inactive')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  foreign key (organization_id, site_id) references public.sites (organization_id, id),
  -- A nozzle always sells the product that is in its tank, at the same site.
  foreign key (site_id, tank_id, product_id) references public.tanks (site_id, id, product_id) on update cascade,
  unique (site_id, id)
);
create index nozzles_organization_site_idx on public.nozzles (organization_id, site_id);
create index nozzles_tank_idx on public.nozzles (tank_id);
create index nozzles_product_idx on public.nozzles (product_id);
