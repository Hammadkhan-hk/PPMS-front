-- The measured dip is also kept in millimetres, next to the litres.
-- Dips saved before this have no millimetres. New ones must have them.

alter table public.shift_tank_dips add column dip_mm numeric(10,3) check (dip_mm >= 0);

create or replace function private.save_dip(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare t public.tanks; dip numeric := private.num(e, 'physical', 3); mm numeric := private.num(e, 'dipMm', 3);
begin
  select * into t from public.tanks where id = c.row_id;
  perform private.need(private.txt(e, 'dipMm') <> '', 'Enter the dip in MM. If the form has no box for it, refresh the page.');
  perform private.need(mm < 1e7, 'Enter a smaller dip in MM.');
  perform private.need(dip <= t.capacity_litres, 'This is more than the tank can hold.');
  perform private.need(abs(dip - private.tank_expected(t.id, c.shift)) <= 50 or private.txt(e, 'notes') <> '', 'The dip is more than 50 L away from the expected stock. Add a reason.');
  insert into public.shift_tank_dips (organization_id, site_id, shift_id, tank_id, opening_litres, dip_litres, dip_mm, reason)
  values (c.org, c.site, c.shift, t.id, private.tank_before(t.id, c.shift), dip, mm, private.txt(e, 'notes'))
  on conflict (shift_id, tank_id) do update set dip_litres = excluded.dip_litres, dip_mm = excluded.dip_mm, reason = excluded.reason;
  return t.id;
end $$;

-- The same as before, with the millimetres of each dip added to its shift.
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
      'fuelType', initcap(p.fuel_type), 'brand', p.brand, 'pack', p.pack_size, 'price', p.price, 'notes', p.notes, 'status', initcap(p.status), 'stock', coalesce(k.packs, 0), 'stockBySite', coalesce(k.by_site, '{}')) order by p.created_at desc), '[]')
      from public.products p left join lateral (select sum(l.packs) as packs, jsonb_object_agg(s.name, l.packs) as by_site from public.lubricant_stock l join public.sites s on s.id = l.site_id where l.product_id = p.id) k on true
      where p.organization_id = org),
    -- Opening stock and meters are the figures the open (or latest) shift started from.
    'tanks', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'organizationId', t.organization_id, 'site', s.name, 'name', t.name, 'product', t.product_id, 'capacity', t.capacity_litres,
      'opening', coalesce(d.opening_litres, t.opening_litres), 'status', initcap(t.status)) order by t.created_at), '[]')
      from public.tanks t join public.sites s on s.id = t.site_id
      left join lateral (select x.opening_litres from public.shift_tank_dips x join public.shifts h on h.id = x.shift_id where x.tank_id = t.id order by h.business_date desc, h.opened_at desc limit 1) d on true
      where t.organization_id = org),
    'nozzles', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'organizationId', n.organization_id, 'site', s.name, 'name', n.name, 'tank', n.tank_id, 'product', n.product_id,
      'opening', coalesce(r.meter, n.opening_meter), 'status', initcap(n.status)) order by n.created_at), '[]')
      from public.nozzles n join public.sites s on s.id = n.site_id
      left join lateral (select x.closing_meter as meter from public.meter_readings x join public.shifts h on h.id = x.shift_id where x.nozzle_id = n.id and h.status = 'closed'
        order by h.business_date desc, h.opened_at desc, x.segment_no desc limit 1) r on true
      where n.organization_id = org),
    'shifts', (select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'organizationId', h.organization_id, 'site', s.name, 'date', h.business_date, 'start', h.opened_at, 'end', h.closed_at,
      'status', initcap(h.status), 'manager', h.operator_name, 'notes', h.notes, 'dips', coalesce(d.dips, '{}'), 'dipsMm', coalesce(d.dips_mm, '{}')) order by h.business_date desc, h.opened_at desc), '[]')
      from public.shifts h join public.sites s on s.id = h.site_id
      left join (select x.shift_id, jsonb_object_agg(x.tank_id, x.dip_litres) as dips, jsonb_object_agg(x.tank_id, x.dip_mm) filter (where x.dip_mm is not null) as dips_mm from public.shift_tank_dips x where x.dip_litres is not null group by x.shift_id) d on d.shift_id = h.id
      where h.organization_id = org),
    'meters', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'organizationId', r.organization_id, 'site', s.name, 'shift', r.shift_id, 'date', h.business_date, 'nozzle', r.nozzle_id, 'tank', r.tank_id,
      'product', r.product_id, 'opening', r.opening_meter, 'closing', r.closing_meter, 'testing', r.testing_litres, 'rate', r.rate, 'final', r.is_final, 'status', 'Posted')
      order by h.business_date, h.opened_at, r.segment_no, r.created_at), '[]')
      from public.meter_readings r join public.shifts h on h.id = r.shift_id join public.sites s on s.id = r.site_id where r.organization_id = org),
    'allocations', (select coalesce(jsonb_object_agg(a.shift_id, a.split), '{}') from (select x.shift_id, jsonb_object_agg(x.product_id,
      jsonb_strip_nulls(jsonb_build_object('credit', x.credit_litres, 'card', x.card_litres, 'own', x.own_use_litres))) as split from public.shift_sales_splits x where x.organization_id = org group by x.shift_id) a),
    'transactions', (select coalesce(jsonb_agg(x.entry || jsonb_build_object('date', h.business_date, 'site', s.name) order by x.created_at desc), '[]') from (
        select t.shift_id, t.created_at, jsonb_strip_nulls(jsonb_build_object('id', t.id, 'organizationId', t.organization_id, 'shift', t.shift_id, 'type', initcap(replace(t.type, '_', ' ')), 'status', initcap(t.status),
          'reference', t.reference, 'party', t.description, 'notes', t.notes, 'amount', t.amount, 'method', t.method, 'account', t.account_id, 'destination', t.destination_account_id, 'customer', t.customer_id, 'voidReason', t.void_reason)) as entry
        from public.transactions t where t.organization_id = org
        union all
        select f.shift_id, f.created_at, jsonb_strip_nulls(jsonb_build_object('id', f.id, 'organizationId', f.organization_id, 'shift', f.shift_id, 'type', 'Customer Credit Fuel Sale', 'status', initcap(f.status),
          'reference', f.reference, 'party', c.name, 'notes', f.notes, 'amount', f.amount, 'method', 'Credit', 'customer', f.customer_id, 'vehicle', f.vehicle_id, 'meter', f.meter_reading_id, 'qty', f.litres, 'rate', f.rate, 'voidReason', f.void_reason))
        from public.fuel_credit_sales f join public.customers c on c.id = f.customer_id where f.organization_id = org
        union all
        select b.shift_id, b.created_at, jsonb_strip_nulls(jsonb_build_object('id', b.id, 'organizationId', b.organization_id, 'shift', b.shift_id, 'type', 'Fuel Stock Receipt', 'status', initcap(b.status),
          'reference', b.reference, 'party', p.name, 'notes', b.notes, 'amount', b.amount, 'method', case when b.paid_from_account_id is null then 'Credit' else initcap(a.type) end, 'account', b.paid_from_account_id,
          'tank', d.tank_id, 'delivery', b.fuel_delivery_id, 'qty', b.quantity, 'rate', b.rate, 'voidReason', b.void_reason))
        from public.supplier_bills b join public.suppliers p on p.id = b.supplier_id left join public.accounts a on a.id = b.paid_from_account_id left join public.fuel_deliveries d on d.id = b.fuel_delivery_id
        where b.organization_id = org
      ) x join public.shifts h on h.id = x.shift_id join public.sites s on s.id = h.site_id),
    'receipts', (select coalesce(jsonb_agg(x.entry || jsonb_build_object('site', s.name) order by x.created_at desc), '[]') from (
        select f.site_id, f.created_at, jsonb_strip_nulls(jsonb_build_object('id', f.id, 'organizationId', f.organization_id, 'shift', f.shift_id, 'kind', 'Receive ' || initcap(p.fuel_type), 'date', f.received_on,
          'product', f.product_id, 'productName', p.name, 'tank', f.tank_id, 'tankName', t.name, 'party', u.name, 'vehicleNumber', f.vehicle_number, 'orderRef', f.order_number, 'invoiceNumber', f.invoice_number,
          'reference', f.delivery_reference, 'arrivalTime', to_char(f.arrival_time, 'HH24:MI'), 'dipTime', to_char(f.dip_time, 'HH24:MI'), 'productQty', f.product_litres, 'orderQty', f.ordered_litres,
          'requiredDip', f.required_dip_mm, 'actualDip', f.actual_dip_mm, 'dipDifference', f.actual_dip_mm - f.required_dip_mm, 'qty', f.received_litres, 'shortageExcess', f.shortage_litres, 'status', initcap(f.status),
          'billed', exists (select 1 from public.supplier_bills b where b.fuel_delivery_id = f.id and b.status = 'posted'))) as entry
        from public.fuel_deliveries f join public.products p on p.id = f.product_id join public.tanks t on t.id = f.tank_id left join public.suppliers u on u.id = f.supplier_id where f.organization_id = org
        union all
        select l.site_id, l.created_at, jsonb_build_object('id', l.id, 'organizationId', l.organization_id, 'shift', l.shift_id, 'kind', 'Receive Lubricants', 'date', l.received_on, 'product', l.product_id, 'productName', p.name,
          'pack', p.pack_size, 'party', u.name, 'orderRef', l.order_number, 'reference', l.delivery_reference, 'qty', l.packs, 'status', initcap(l.status))
        from public.lubricant_deliveries l join public.products p on p.id = l.product_id join public.suppliers u on u.id = l.supplier_id where l.organization_id = org
      ) x join public.sites s on s.id = x.site_id),
    'sales', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'organizationId', l.organization_id, 'site', s.name, 'shift', l.shift_id, 'date', h.business_date, 'product', l.product_id, 'qty', l.packs, 'rate', l.rate,
      'method', l.method, 'account', l.account_id, 'customer', l.customer_id, 'notes', l.notes, 'status', initcap(l.status)) order by l.created_at desc), '[]')
      from public.lubricant_sales l join public.shifts h on h.id = l.shift_id join public.sites s on s.id = l.site_id where l.organization_id = org),
    'facilities', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'organizationId', f.organization_id, 'site', s.name, 'name', f.name, 'type', f.type, 'tenant', f.tenant_name, 'rent', f.monthly_rent,
      'start', f.agreement_start, 'end', f.agreement_end, 'due', f.rent_due_day, 'notes', f.notes, 'status', case when f.status = 'inactive' then 'Inactive' when f.tenant_name <> '' then 'Occupied' else 'Vacant' end) order by f.created_at desc), '[]')
      from public.facilities f join public.sites s on s.id = f.site_id where f.organization_id = org),
    'nfr', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'organizationId', b.organization_id, 'site', s.name, 'shift', b.shift_id, 'date', h.business_date, 'facility', b.facility_id, 'period', to_char(b.period, 'YYYY-MM'),
      'due', b.due_on, 'amount', b.amount, 'received', (select coalesce(sum(p.amount), 0) from public.rent_payments p where p.rent_bill_id = b.id and p.status = 'posted'), 'notes', b.notes, 'status', initcap(b.status)) order by b.created_at desc), '[]')
      from public.rent_bills b join public.shifts h on h.id = b.shift_id join public.sites s on s.id = b.site_id where b.organization_id = org),
    'rentPayments', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'organizationId', p.organization_id, 'site', s.name, 'shift', p.shift_id, 'date', h.business_date, 'bill', p.rent_bill_id, 'account', p.account_id,
      'amount', p.amount, 'status', initcap(p.status)) order by p.created_at desc), '[]')
      from public.rent_payments p join public.shifts h on h.id = p.shift_id join public.sites s on s.id = p.site_id where p.organization_id = org),
    'customers', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'organizationId', c.organization_id, 'site', s.name, 'name', c.name, 'contact', c.contact_name, 'phone', c.phone, 'limit', c.credit_limit, 'terms', c.terms_days,
      'opening', c.opening_balance, 'notes', c.notes, 'status', initcap(c.status), 'vehicles', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'registration', v.registration, 'type', v.vehicle_type, 'driver', v.driver_name, 'phone', v.phone)
        order by v.created_at), '[]') from public.customer_vehicles v where v.customer_id = c.id)) order by c.created_at desc), '[]')
      from public.customers c join public.sites s on s.id = c.site_id where c.organization_id = org),
    'accounts', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'organizationId', a.organization_id, 'site', s.name, 'name', a.name, 'type', initcap(a.type), 'bank', a.bank_name, 'number', a.account_number,
      'opening', a.opening_balance, 'status', initcap(a.status)) order by a.created_at desc), '[]') from public.accounts a join public.sites s on s.id = a.site_id where a.organization_id = org),
    'suppliers', (select coalesce(jsonb_agg(u.name order by u.name), '[]') from public.suppliers u where u.organization_id = org and u.status = 'active'),
    'priceHistory', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'organizationId', p.organization_id, 'product', p.product_id, 'old', p.previous_price, 'price', p.price,
      'at', to_char(p.effective_at at time zone 'Asia/Karachi', 'DD/MM/YYYY, HH24:MI'), 'reason', p.reason) order by p.effective_at desc), '[]')
      from public.product_prices p where p.organization_id = org and p.previous_price is not null)
  );
end $$;
