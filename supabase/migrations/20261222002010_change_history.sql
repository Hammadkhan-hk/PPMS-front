-- Module 10: Change history
-- Written only by the database itself. Nobody can edit or delete it from the app.

create table public.audit_log (
  id              bigint generated always as identity primary key,
  organization_id uuid references public.organizations (id),
  -- No link on site_id and record_id: history must outlive a deleted tank.
  site_id         uuid,
  actor_id        uuid references public.profiles (id),
  actor_name      text not null default '',
  action          text not null check (action in ('insert', 'update', 'delete')),
  table_name      text not null,
  record_id       uuid not null,
  reason          text,
  old_values      jsonb,
  new_values      jsonb,
  created_at      timestamptz not null default now()
);
create index audit_log_organization_idx on public.audit_log (organization_id, created_at desc);
create index audit_log_record_idx on public.audit_log (record_id);
create index audit_log_actor_idx on public.audit_log (actor_id);
