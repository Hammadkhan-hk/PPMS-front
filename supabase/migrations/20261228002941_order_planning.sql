-- Order planning: the litres a site plans to order of each fuel, for each day. One figure per site, fuel and day.
-- A plan never changes tank stock. Only a delivery does.

create table public.fuel_orders (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  site_id         uuid not null,
  product_id      uuid not null,
  business_date   date not null,
  litres          numeric(12,3) not null check (litres > 0),
  created_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  updated_at      timestamptz not null default now(),
  constraint fuel_orders_one_per_day unique (site_id, product_id, business_date),
  foreign key (organization_id, site_id) references public.sites (organization_id, id),
  foreign key (organization_id, product_id) references public.products (organization_id, id)
);
create index fuel_orders_organization_site_idx on public.fuel_orders (organization_id, site_id);
create index fuel_orders_product_idx on public.fuel_orders (organization_id, product_id);
create trigger a_stamp before insert on public.fuel_orders for each row execute function private.stamp();
create trigger z_touch before update on public.fuel_orders for each row execute function private.touch();
create trigger z_audit after insert or update or delete on public.fuel_orders for each row execute function private.write_audit();

alter table public.fuel_orders enable row level security;
revoke all on public.fuel_orders from anon, authenticated;
grant select on public.fuel_orders to authenticated, service_role;
create policy see on public.fuel_orders for select to authenticated using ((select private.my_role()) = 'super_admin'
  or (organization_id = (select private.my_org_id()) and ((select private.my_role()) = 'admin' or site_id = (select private.my_site_id()))));

-- Zero litres takes the order away. A closed day keeps the order it had.
create function private.save_fuel_order(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare
  product uuid := private.ref(e, 'product'); day date := private.day(e, 'date'); amount numeric := private.num(e, 'qty', 3);
  today date := (now() at time zone 'Asia/Karachi')::date; first_day date; result uuid;
begin
  perform private.need(exists (select 1 from public.tanks t join public.products p on p.id = t.product_id
    where t.site_id = c.site and t.product_id = product and t.status = 'active' and p.category = 'fuel'), 'Choose a fuel this site has a tank for.');
  first_day := coalesce((select h.business_date from public.shifts h where h.id = c.shift),
    (select max(h.business_date) + 1 from public.shifts h where h.site_id = c.site and h.status = 'closed'), today);
  perform private.need(day is not null and day >= first_day, 'Choose a day that is not closed yet.');
  perform private.need(day <= today + 60, 'Choose a day within the next 60 days.');
  if amount = 0 then
    delete from public.fuel_orders f where f.site_id = c.site and f.product_id = product and f.business_date = day returning f.id into result;
    perform private.need(result is not null, 'Enter the litres to order.');
    return result;
  end if;
  insert into public.fuel_orders (id, organization_id, site_id, product_id, business_date, litres) values (c.new_id, c.org, c.site, product, day, amount)
  on conflict on constraint fuel_orders_one_per_day do update set litres = excluded.litres returning id into result;
  return result;
end $$;
revoke execute on function private.save_fuel_order(jsonb, private.context) from public, anon, authenticated;

-- As before, with planned orders.
create or replace function private.save(kind text, e jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c private.context; t text; found_org uuid; found_site uuid; problem text; result uuid;
  for_managers constant text[] := '{Open shift,Close shift,Reading,Readings,DIP,Tank,Delete tank,Nozzle,Transaction,Receipt,Sales split,Sale,NFR,Rent payment,Profile,Password,Status,Price,Ask to delete shift,Fuel order}';
  for_admins constant text[] := for_managers || '{Reopen,Delete shift,Decline deletion,Void,Product,Customer,Vehicle,Account,Facility,Reset password}'::text[];
  for_super constant text[] := for_admins || '{Organization,Site,User}'::text[];
begin
  c.user_id := (select auth.uid());
  c.role := private.my_role();
  if not coalesce(kind = any (case c.role when 'super_admin' then for_super when 'admin' then for_admins when 'operation_manager' then for_managers end), false) then
    raise exception 'Your account cannot do this.' using errcode = '42501';
  end if;
  c.new_id := coalesce(private.ref(e, 'newId'), gen_random_uuid());
  -- The same form sent twice, for example after a dropped connection, is saved once.
  if exists (select 1 from public.audit_log a where a.record_id = c.new_id and a.actor_id = c.user_id) then return c.new_id; end if;

  c.org := case c.role when 'super_admin' then private.ref(e, 'organizationId') else private.my_org_id() end;
  if private.ref(e, 'row') is not null then
    foreach t in array coalesce(private.row_tables(kind, e), '{}') loop
      execute format('select id, %s, %s from public.%I where id = $1',
        case t when 'organizations' then 'id' else 'organization_id' end,
        case when t in ('organizations', 'products') then 'null::uuid' when t = 'sites' then 'id' else 'site_id' end, t)
        into c.row_id, found_org, found_site using private.ref(e, 'row');
      exit when c.row_id is not null;
    end loop;
    if c.row_id is null or (c.role <> 'super_admin' and found_org is distinct from c.org) or (c.role = 'operation_manager' and kind <> 'Price' and found_site is distinct from private.my_site_id()) then
      raise exception 'This record was not found at your site or organization.' using errcode = '42501';
    end if;
    c.org := found_org;
  elsif kind = any ('{Price,Vehicle,Delete tank,DIP,Reading,Close shift,Reopen,Delete shift,Ask to delete shift,Decline deletion,Sales split,Rent payment,Void,Reset password,Status}'::text[]) then
    perform private.fail('Choose a record first.');
  end if;
  c.site := case when c.role = 'operation_manager' then private.my_site_id() else coalesce(found_site,
    (select s.id from public.sites s where s.organization_id = c.org and s.name = private.txt(e, 'site') and s.status = 'active')) end;

  -- One change at a time per site, so two people cannot both spend the last of something. A price change holds the whole organization.
  if kind = any ('{Price,Product,Organization}'::text[]) or (kind = 'Transaction' and private.txt(e, 'type') = 'Supplier Payment') then
    perform pg_advisory_xact_lock(hashtextextended(coalesce(c.org, c.new_id)::text, 1));
  elsif c.org is not null then
    perform pg_advisory_xact_lock_shared(hashtextextended(c.org::text, 1));
  end if;
  if c.site is not null then perform pg_advisory_xact_lock(hashtextextended(c.site::text, 2)); end if;
  select s.id into c.shift from public.shifts s where s.site_id = c.site and s.status = 'open';

  if kind = any ('{Tank,Nozzle,Customer,Account,Facility,Fuel order}'::text[]) and c.site is null then perform private.fail('Choose a site.'); end if;
  if kind = any ('{Reading,Readings,DIP,Sale,NFR,Rent payment,Transaction,Void,Receipt}'::text[]) and c.shift is null then perform private.fail('Open a shift for this site first.'); end if;
  if kind = any ('{Product,Site}'::text[]) and c.org is null then perform private.fail('Choose an organization.'); end if;
  if kind = 'Status' then
    if (e ->> 'active') is null or coalesce(case e ->> 'table' when 'organizations' then c.role = 'super_admin' when 'users' then private.may_manage_user(c.row_id)
         when 'tanks' then true when 'nozzles' then true else c.role <> 'operation_manager' end, false) is false then
      raise exception 'Your account cannot do this.' using errcode = '42501';
    end if;
  end if;

  result := case kind
    when 'Organization' then private.save_organization(e, c) when 'Site' then private.save_site(e, c) when 'User' then private.save_user(e, c)
    when 'Profile' then private.save_profile(e, c) when 'Password' then private.note_password(c.user_id, c) when 'Reset password' then private.note_password(c.row_id, c)
    when 'Product' then private.save_product(e, c) when 'Price' then private.save_price(e, c) when 'Customer' then private.save_customer(e, c)
    when 'Vehicle' then private.save_vehicle(e, c) when 'Account' then private.save_account(e, c) when 'Facility' then private.save_facility(e, c)
    when 'Tank' then private.save_tank(e, c) when 'Delete tank' then private.delete_tank(c) when 'Nozzle' then private.save_nozzle(e, c) when 'Status' then private.save_status(e, c)
    when 'Open shift' then private.open_shift(e, c) when 'Close shift' then private.close_shift(e, c) when 'Reopen' then private.reopen_shift(e, c)
    when 'Delete shift' then private.delete_shift(e, c) when 'Ask to delete shift' then private.ask_delete_shift(e, c) when 'Decline deletion' then private.decline_deletion(e, c)
    when 'Reading' then private.save_reading(e, c) when 'Readings' then private.save_readings(e, c) when 'DIP' then private.save_dip(e, c) when 'Sales split' then private.save_split(e, c)
    when 'Receipt' then private.save_receipt(e, c) when 'Sale' then private.save_lubricant_sale(e, c) when 'NFR' then private.save_rent_bill(e, c)
    when 'Rent payment' then private.save_rent_payment(e, c) when 'Transaction' then private.save_transaction(e, c) when 'Void' then private.void_entry(e, c)
    when 'Fuel order' then private.save_fuel_order(e, c)
  end;
  return result;
exception when unique_violation then
  get stacked diagnostics problem = constraint_name;
  perform private.fail(case problem
    when 'organizations_name_key' then 'An organization with this name already exists.'
    when 'sites_name_key' then 'A site with this name already exists. Choose a different name.'
    when 'profiles_email_key' then 'Another account already uses this email.'
    when 'products_code_key' then 'A product with this code already exists.'
    when 'tanks_name_key' then 'This site already has a tank with that name.'
    when 'customer_vehicles_registration_key' then 'This vehicle is already registered.'
    when 'rent_bills_one_per_month' then 'This facility is already billed for that month.'
    when 'shifts_one_open_per_site' then 'This site already has an open shift.'
    else 'This is already saved.' end);
end $$;

-- As before, with planned orders.
create or replace function public.workspace(organization uuid default null) returns jsonb language plpgsql stable set search_path = '' as $$
declare
  role_name text := private.my_role();
  org uuid := case when role_name = 'super_admin' then organization else private.my_org_id() end;
begin
  if role_name is null then return null; end if;
  if org is null or not exists (select 1 from public.organizations o where o.id = org and o.status = 'active') then
    select o.id into org from public.organizations o where o.status = 'active' order by o.created_at limit 1;
  end if;
  return jsonb_build_object(
    'userId', (select auth.uid()),
    'organizationId', org,
    'organizations', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'status', initcap(o.status)) order by o.created_at desc), '[]') from public.organizations o),
    'settings', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'site', s.name, 'organizationId', s.organization_id, 'address', s.address,
      'start', to_char(s.day_starts_at, 'HH24:MI'), 'status', initcap(s.status)) order by s.created_at desc), '[]') from public.sites s),
    'users', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'email', p.email, 'phone', p.phone,
      'role', case p.role when 'super_admin' then 'SuperAdmin' when 'admin' then 'Portal Admin' else 'Operation Manager' end,
      'organizationId', p.organization_id, 'site', s.name, 'status', initcap(p.status)) order by p.created_at desc), '[]') from public.profiles p left join public.sites s on s.id = p.site_id),
    'products', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'organizationId', p.organization_id, 'name', p.name, 'code', p.code, 'category', initcap(p.category),
      'fuelType', initcap(p.fuel_type), 'brand', p.brand, 'pack', p.pack_size, 'price', p.price,
      'priceBySite', (select coalesce(jsonb_object_agg(s.name, coalesce(x.price, p.price)), '{}') from public.sites s left join public.site_prices x on x.site_id = s.id and x.product_id = p.id
        where s.organization_id = p.organization_id and s.status = 'active'),
      'notes', p.notes, 'status', initcap(p.status), 'stock', coalesce(k.packs, 0), 'stockBySite', coalesce(k.by_site, '{}')) order by p.created_at desc), '[]')
      from public.products p left join lateral (select sum(l.packs) as packs, jsonb_object_agg(s.name, l.packs) as by_site from public.lubricant_stock l join public.sites s on s.id = l.site_id where l.product_id = p.id) k on true
      where p.organization_id = org),
    -- Opening stock and meters are the figures the open (or latest) shift started from.
    'tanks', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'organizationId', t.organization_id, 'site', s.name, 'name', t.name, 'product', t.product_id, 'capacity', t.capacity_litres,
      'opening', coalesce(d.opening_litres, t.opening_litres), 'status', initcap(t.status)) order by t.created_at), '[]')
      from public.tanks t join public.sites s on s.id = t.site_id
      left join lateral (select x.opening_litres from public.shift_tank_dips x join public.shifts h on h.id = x.shift_id where x.tank_id = t.id and h.status <> 'deleted' order by h.business_date desc, h.opened_at desc limit 1) d on true
      where t.organization_id = org),
    'nozzles', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'organizationId', n.organization_id, 'site', s.name, 'name', n.name, 'tank', n.tank_id, 'product', n.product_id,
      'opening', coalesce(r.meter, n.opening_meter), 'status', initcap(n.status)) order by n.created_at), '[]')
      from public.nozzles n join public.sites s on s.id = n.site_id
      left join lateral (select x.closing_meter as meter from public.meter_readings x join public.shifts h on h.id = x.shift_id where x.nozzle_id = n.id and h.status = 'closed'
        order by h.business_date desc, h.opened_at desc, x.segment_no desc limit 1) r on true
      where n.organization_id = org),
    'shifts', (select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'organizationId', h.organization_id, 'site', s.name, 'date', h.business_date, 'start', h.opened_at, 'end', h.closed_at,
      'status', initcap(h.status), 'manager', h.operator_name, 'notes', h.notes, 'dips', coalesce(d.dips, '{}'), 'dipsMm', coalesce(d.dips_mm, '{}'), 'stockOpening', coalesce(o.litres, '{}'), 'deletedAt', h.deleted_at, 'deletedBy', private.name_of(h.deleted_by), 'deleteReason', h.delete_reason, 'latest', private.is_latest_shift(h.id)) order by h.business_date desc, h.opened_at desc), '[]')
      from public.shifts h join public.sites s on s.id = h.site_id
      left join (select x.shift_id, jsonb_object_agg(x.tank_id, x.dip_litres) as dips, jsonb_object_agg(x.tank_id, x.dip_mm) filter (where x.dip_mm is not null) as dips_mm from public.shift_tank_dips x where x.dip_litres is not null group by x.shift_id) d on d.shift_id = h.id
      left join (select x.shift_id, jsonb_object_agg(x.tank_id, x.opening_litres) as litres from public.shift_tank_dips x group by x.shift_id) o on o.shift_id = h.id
      where h.organization_id = org and (h.status <> 'deleted' or role_name = 'super_admin')),
    'meters', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'organizationId', r.organization_id, 'site', s.name, 'shift', r.shift_id, 'date', h.business_date, 'nozzle', r.nozzle_id, 'tank', r.tank_id,
      'product', r.product_id, 'opening', r.opening_meter, 'closing', r.closing_meter, 'testing', r.testing_litres, 'rate', r.rate, 'final', r.is_final, 'status', 'Posted', 'createdAt', r.created_at, 'updatedAt', r.updated_at)
      order by h.business_date, h.opened_at, r.segment_no, r.created_at), '[]')
      from public.meter_readings r join public.shifts h on h.id = r.shift_id join public.sites s on s.id = r.site_id where r.organization_id = org and (h.status <> 'deleted' or role_name = 'super_admin')),
    'allocations', (select coalesce(jsonb_object_agg(a.shift_id, a.split), '{}') from (select x.shift_id, jsonb_object_agg(x.product_id,
      jsonb_strip_nulls(jsonb_build_object('credit', x.credit_litres, 'card', x.card_litres, 'own', x.own_use_litres))) as split from public.shift_sales_splits x where x.organization_id = org group by x.shift_id) a),
    'transactions', (select coalesce(jsonb_agg(x.entry || jsonb_build_object('date', coalesce(x.entry ->> 'receivedOn', h.business_date::text), 'site', s.name) order by x.created_at desc), '[]') from (
        select t.shift_id, t.created_at, jsonb_strip_nulls(jsonb_build_object('id', t.id, 'organizationId', t.organization_id, 'shift', t.shift_id, 'type', initcap(replace(t.type, '_', ' ')), 'status', initcap(t.status),
          'reference', t.reference, 'party', t.description, 'notes', t.notes, 'amount', t.amount, 'method', nullif(t.method, ''), 'category', nullif(t.category, ''), 'receivedOn', t.received_on, 'account', t.account_id, 'destination', t.destination_account_id, 'customer', t.customer_id, 'voidReason', t.void_reason, 'createdAt', t.created_at, 'updatedAt', t.voided_at)) as entry
        from public.transactions t where t.organization_id = org
        union all
        select f.shift_id, f.created_at, jsonb_strip_nulls(jsonb_build_object('id', f.id, 'organizationId', f.organization_id, 'shift', f.shift_id, 'type', 'Customer Credit Fuel Sale', 'status', initcap(f.status),
          'reference', f.reference, 'party', c.name, 'notes', f.notes, 'amount', f.amount, 'method', 'Credit', 'customer', f.customer_id, 'vehicle', f.vehicle_id, 'meter', f.meter_reading_id, 'product', m.product_id, 'qty', f.litres, 'rate', f.rate, 'voidReason', f.void_reason, 'createdAt', f.created_at, 'updatedAt', f.voided_at))
        from public.fuel_credit_sales f join public.customers c on c.id = f.customer_id join public.meter_readings m on m.id = f.meter_reading_id where f.organization_id = org
        union all
        select b.shift_id, b.created_at, jsonb_strip_nulls(jsonb_build_object('id', b.id, 'organizationId', b.organization_id, 'shift', b.shift_id, 'type', 'Fuel Stock Receipt', 'status', initcap(b.status),
          'reference', b.reference, 'party', p.name, 'notes', b.notes, 'amount', b.amount, 'method', case when b.paid_from_account_id is null then 'Credit' else initcap(a.type) end, 'account', b.paid_from_account_id,
          'tank', d.tank_id, 'delivery', b.fuel_delivery_id, 'qty', b.quantity, 'rate', b.rate, 'voidReason', b.void_reason, 'createdAt', b.created_at, 'updatedAt', b.voided_at))
        from public.supplier_bills b join public.suppliers p on p.id = b.supplier_id left join public.accounts a on a.id = b.paid_from_account_id left join public.fuel_deliveries d on d.id = b.fuel_delivery_id
        where b.organization_id = org
      ) x join public.shifts h on h.id = x.shift_id join public.sites s on s.id = h.site_id where (h.status <> 'deleted' or role_name = 'super_admin')),
    'receipts', (select coalesce(jsonb_agg(x.entry || jsonb_build_object('site', s.name) order by x.created_at desc), '[]') from (
        select f.shift_id, f.site_id, f.created_at, jsonb_strip_nulls(jsonb_build_object('id', f.id, 'organizationId', f.organization_id, 'shift', f.shift_id, 'kind', 'Receive ' || initcap(p.fuel_type), 'date', f.received_on,
          'product', f.product_id, 'productName', p.name, 'tank', f.tank_id, 'tankName', t.name, 'party', u.name, 'vehicleNumber', f.vehicle_number, 'orderRef', f.order_number, 'invoiceNumber', f.invoice_number,
          'reference', f.delivery_reference, 'arrivalTime', to_char(f.arrival_time, 'HH24:MI'), 'dipTime', to_char(f.dip_time, 'HH24:MI'), 'productQty', f.product_litres, 'orderQty', f.ordered_litres,
          'requiredDip', f.required_dip_mm, 'actualDip', f.actual_dip_mm, 'dipDifference', f.actual_dip_mm - f.required_dip_mm, 'qty', f.received_litres, 'shortageExcess', f.shortage_litres, 'status', initcap(f.status), 'createdAt', f.created_at, 'updatedAt', f.voided_at,
          'billed', exists (select 1 from public.supplier_bills b where b.fuel_delivery_id = f.id and b.status = 'posted'))) as entry
        from public.fuel_deliveries f join public.products p on p.id = f.product_id join public.tanks t on t.id = f.tank_id left join public.suppliers u on u.id = f.supplier_id where f.organization_id = org
        union all
        select l.shift_id, l.site_id, l.created_at, jsonb_build_object('id', l.id, 'organizationId', l.organization_id, 'shift', l.shift_id, 'kind', 'Receive Lubricants', 'date', l.received_on, 'product', l.product_id, 'productName', p.name,
          'pack', p.pack_size, 'party', u.name, 'orderRef', l.order_number, 'reference', l.delivery_reference, 'qty', l.packs, 'status', initcap(l.status), 'createdAt', l.created_at, 'updatedAt', l.voided_at)
        from public.lubricant_deliveries l join public.products p on p.id = l.product_id join public.suppliers u on u.id = l.supplier_id where l.organization_id = org
      ) x join public.shifts h on h.id = x.shift_id join public.sites s on s.id = x.site_id where (h.status <> 'deleted' or role_name = 'super_admin')),
    'sales', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'organizationId', l.organization_id, 'site', s.name, 'shift', l.shift_id, 'date', h.business_date, 'product', l.product_id, 'qty', l.packs, 'rate', l.rate,
      'method', l.method, 'account', l.account_id, 'customer', l.customer_id, 'notes', l.notes, 'status', initcap(l.status), 'createdAt', l.created_at, 'updatedAt', l.voided_at) order by l.created_at desc), '[]')
      from public.lubricant_sales l join public.shifts h on h.id = l.shift_id join public.sites s on s.id = l.site_id where l.organization_id = org and (h.status <> 'deleted' or role_name = 'super_admin')),
    'facilities', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'organizationId', f.organization_id, 'site', s.name, 'name', f.name, 'type', f.type, 'tenant', f.tenant_name, 'rent', f.monthly_rent,
      'start', f.agreement_start, 'end', f.agreement_end, 'due', f.rent_due_day, 'notes', f.notes, 'status', case when f.status = 'inactive' then 'Inactive' when f.tenant_name <> '' then 'Occupied' else 'Vacant' end) order by f.created_at desc), '[]')
      from public.facilities f join public.sites s on s.id = f.site_id where f.organization_id = org),
    'nfr', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'organizationId', b.organization_id, 'site', s.name, 'shift', b.shift_id, 'date', h.business_date, 'facility', b.facility_id, 'period', to_char(b.period, 'YYYY-MM'),
      'due', b.due_on, 'amount', b.amount, 'received', (select coalesce(sum(p.amount), 0) from public.rent_payments p where p.rent_bill_id = b.id and p.status = 'posted'), 'notes', b.notes, 'status', initcap(b.status), 'createdAt', b.created_at, 'updatedAt', b.voided_at) order by b.created_at desc), '[]')
      from public.rent_bills b join public.shifts h on h.id = b.shift_id join public.sites s on s.id = b.site_id where b.organization_id = org and (h.status <> 'deleted' or role_name = 'super_admin')),
    'rentPayments', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'organizationId', p.organization_id, 'site', s.name, 'shift', p.shift_id, 'date', h.business_date, 'bill', p.rent_bill_id, 'account', p.account_id,
      'amount', p.amount, 'status', initcap(p.status), 'createdAt', p.created_at, 'updatedAt', p.voided_at) order by p.created_at desc), '[]')
      from public.rent_payments p join public.shifts h on h.id = p.shift_id join public.sites s on s.id = p.site_id where p.organization_id = org and (h.status <> 'deleted' or role_name = 'super_admin')),
    'customers', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'organizationId', c.organization_id, 'site', s.name, 'name', c.name, 'contact', c.contact_name, 'phone', c.phone, 'limit', c.credit_limit, 'terms', c.terms_days,
      'opening', c.opening_balance, 'notes', c.notes, 'status', initcap(c.status), 'vehicles', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'registration', v.registration, 'type', v.vehicle_type, 'driver', v.driver_name, 'phone', v.phone)
        order by v.created_at), '[]') from public.customer_vehicles v where v.customer_id = c.id)) order by c.created_at desc), '[]')
      from public.customers c join public.sites s on s.id = c.site_id where c.organization_id = org),
    'accounts', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'organizationId', a.organization_id, 'site', s.name, 'name', a.name, 'type', initcap(a.type), 'bank', a.bank_name, 'number', a.account_number,
      'opening', a.opening_balance, 'status', initcap(a.status)) order by a.created_at desc), '[]') from public.accounts a join public.sites s on s.id = a.site_id where a.organization_id = org),
    'suppliers', (select coalesce(jsonb_agg(u.name order by u.name), '[]') from public.suppliers u where u.organization_id = org and u.status = 'active'),
    'priceHistory', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'organizationId', p.organization_id, 'product', p.product_id, 'site', coalesce(s.name, 'All sites'), 'old', p.previous_price, 'price', p.price,
      'at', to_char(p.effective_at at time zone 'Asia/Karachi', 'DD/MM/YYYY, HH24:MI'), 'reason', p.reason, 'by', private.name_of(p.created_by), 'day', h.business_date) order by p.effective_at desc), '[]')
      from public.product_prices p left join public.sites s on s.id = p.site_id
      -- The shift that was open then: its day can be earlier than the day the price was typed in.
      left join lateral (select x.business_date from public.shifts x where x.site_id = p.site_id and x.status <> 'deleted' and p.created_at >= x.opened_at and (x.closed_at is null or p.created_at < x.closed_at) order by x.opened_at desc limit 1) h on true
      where p.organization_id = org and p.previous_price is not null),
    'fuelOrders', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'organizationId', f.organization_id, 'site', s.name, 'product', f.product_id, 'date', f.business_date, 'qty', f.litres) order by f.business_date), '[]')
      from public.fuel_orders f join public.sites s on s.id = f.site_id where f.organization_id = org),
    -- Waiting for an answer, or answered in the last three days.
    'deleteRequests', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'organizationId', r.organization_id, 'site', s.name, 'shift', r.shift_id, 'date', h.business_date, 'status', initcap(r.status),
      'reason', r.reason, 'answer', r.answer, 'by', private.name_of(r.created_by), 'decidedBy', private.name_of(r.decided_by)) order by r.created_at desc), '[]')
      from public.shift_delete_requests r join public.shifts h on h.id = r.shift_id join public.sites s on s.id = r.site_id
      where r.organization_id = org and (r.status = 'waiting' or r.decided_at > now() - interval '3 days'))
  );
end $$;
