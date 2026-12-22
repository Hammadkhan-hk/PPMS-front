-- Module 1: Organizations and users
-- Everything else hangs off these three tables. Sign-in itself lives in Supabase Auth (auth.users).

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

-- New tables and functions are closed until a grant opens them.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon, authenticated;

create table public.organizations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (btrim(name) <> ''),
  status      text not null default 'active' check (status in ('active', 'inactive')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid
);
create unique index organizations_name_key on public.organizations (lower(name));

create table public.sites (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  name            text not null check (btrim(name) <> ''),
  address         text not null default '',
  day_starts_at   time not null default '07:00',
  status          text not null default 'active' check (status in ('active', 'inactive')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid,
  unique (organization_id, id)
);
create unique index sites_name_key on public.sites (organization_id, lower(name));

create table public.profiles (
  id              uuid primary key references auth.users (id),
  organization_id uuid references public.organizations (id),
  site_id         uuid,
  role            text not null check (role in ('super_admin', 'admin', 'operation_manager')),
  full_name       text not null check (btrim(full_name) <> ''),
  email           text not null check (btrim(email) <> ''),
  phone           text not null default '',
  status          text not null default 'active' check (status in ('active', 'inactive')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  foreign key (organization_id, site_id) references public.sites (organization_id, id),
  constraint profiles_role_scope check (
    (role = 'super_admin'       and organization_id is null     and site_id is null) or
    (role = 'admin'             and organization_id is not null and site_id is null) or
    (role = 'operation_manager' and organization_id is not null and site_id is not null)
  )
);
create unique index profiles_email_key on public.profiles (lower(email));
create index profiles_organization_site_idx on public.profiles (organization_id, site_id);

alter table public.organizations add foreign key (created_by) references public.profiles (id);
alter table public.sites         add foreign key (created_by) references public.profiles (id);
