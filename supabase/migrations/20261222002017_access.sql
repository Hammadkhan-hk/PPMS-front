-- Who can see what. Follows docs/ROLE_ACCESS.md.
-- Nobody can write to a table directly. Every change goes through save() in the saving migration, which checks who is asking.
-- Signed-out visitors get nothing at all: there is no grant to anon anywhere.

do $$
declare
  t text;
  is_super text := $e$(select private.my_role()) = 'super_admin'$e$;
  in_org   text := $e$organization_id = (select private.my_org_id())$e$;
  is_admin text := $e$(select private.my_role()) = 'admin'$e$;
  own_site text := $e$site_id = (select private.my_site_id())$e$;
  -- Super Admin everywhere, Admin in the organization, Operation Manager at the site.
  everyone text := format('%s or (%s and (%s or %s))', is_super, in_org, is_admin, own_site);
  -- The same, without Operation Managers.
  admins   text := format('%s or (%s and %s)', is_super, in_org, is_admin);
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant select on public.%I to service_role', t);
  end loop;

  -- Seen by everyone within their own reach.
  foreach t in array array['tanks','nozzles','shifts','shift_tank_dips','meter_readings','shift_sales_splits','accounts','customers','customer_vehicles',
    'fuel_credit_sales','fuel_deliveries','lubricant_deliveries','lubricant_sales','lubricant_adjustments','transactions','supplier_bills',
    'facilities','rent_bills','rent_payments'] loop
    execute format('create policy see on public.%I for select to authenticated using (%s)', t, everyone);
  end loop;

  -- The catalogue and supplier list belong to the organization.
  execute format('create policy see on public.products for select to authenticated using (%s or %s)', is_super, in_org);
  execute format('create policy see on public.suppliers for select to authenticated using (%s or %s)', is_super, in_org);
  execute format('create policy see on public.product_prices for select to authenticated using (%s)', admins);
  execute format('create policy see on public.audit_log for select to authenticated using (%s)', admins);

  -- Organizations and sites: seen within reach.
  execute format('create policy see on public.organizations for select to authenticated using (%s or id = (select private.my_org_id()))', is_super);
  execute format('create policy see on public.sites for select to authenticated using (%s or (%s and (%s or id = (select private.my_site_id()))))', is_super, in_org, is_admin);

  -- Users: yourself, and for admins the people in the organization.
  execute format('create policy see on public.profiles for select to authenticated using (id = (select auth.uid()) or %s)', admins);
end $$;
