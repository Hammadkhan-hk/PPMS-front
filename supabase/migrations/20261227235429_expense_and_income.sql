-- Expenses come off the sale, never off an account. Credit sales are entered by product, customer payments by the day they came in,
-- and an organization needs an active admin before it gets a site manager.

alter table public.transactions
  alter column account_id drop not null,
  add column category text not null default '',
  add column received_on date,
  add constraint transactions_account_unless_expense check (type = 'expense' or account_id is not null),
  add constraint transactions_category_only_on_expense check (category = '' or type = 'expense'),
  add constraint transactions_received_only_on_payment check (received_on is null or type = 'customer_payment');

-- As before, without expenses. Older expenses keep the account they named, but no longer change its balance.
create or replace view public.account_balances with (security_invoker = true) as
select a.id as account_id, a.organization_id, a.site_id, a.name, a.type,
  a.opening_balance
  + coalesce((select sum(case when t.type in ('customer_payment', 'fuel_collection', 'adjustment') then t.amount when t.type = 'expense' then 0 else -t.amount end)
              from public.transactions t where t.account_id = a.id and t.status = 'posted'), 0)
  + coalesce((select sum(t.amount) from public.transactions t where t.destination_account_id = a.id and t.status = 'posted'), 0)
  + coalesce((select sum(s.amount) from public.lubricant_sales s where s.account_id = a.id and s.status = 'posted'), 0)
  + coalesce((select sum(p.amount) from public.rent_payments p where p.account_id = a.id and p.status = 'posted'), 0)
  - coalesce((select sum(b.amount) from public.supplier_bills b where b.paid_from_account_id = a.id and b.status = 'posted'), 0) as balance
from public.accounts a;

create or replace function private.save_user(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare
  old public.profiles; r text; o uuid; s uuid;
begin
  if c.row_id is not null then select * into old from public.profiles where id = c.row_id and role <> 'super_admin'; end if;
  perform private.need(c.row_id is null or old.id is not null, 'You cannot change this account.');
  perform private.need(private.txt(e, 'name') <> '', 'Enter the person''s name.');
  perform private.check_email(e, old.id);
  r := coalesce(old.role, case private.txt(e, 'role') when 'Portal Admin' then 'admin' when 'Operation Manager' then 'operation_manager' end);
  perform private.need(r is not null, 'Choose a role.');
  o := coalesce(old.organization_id, private.ref(e, 'organizationId'));
  perform private.need(o is not null, 'Choose an organization for this account.');
  if r = 'operation_manager' then
    select id into s from public.sites where organization_id = o and name = private.txt(e, 'site') and (status = 'active' or id = old.site_id);
    perform private.need(s is not null, 'Choose a site in this organization.');
  end if;
  if old.id is not null then
    update public.profiles set full_name = private.txt(e, 'name'), phone = private.txt(e, 'phone'), site_id = s,
      status = coalesce(nullif(lower(private.txt(e, 'status')), ''), status) where id = old.id;
    return old.id;
  end if;
  perform private.need(r <> 'operation_manager' or exists (select 1 from public.profiles p where p.organization_id = o and p.role = 'admin' and p.status = 'active'),
    'Add an admin first. This organization has no active admin, so a site manager cannot be added yet.');
  insert into public.profiles (id, organization_id, site_id, role, full_name, email, phone)
  select u.id, o, s, r, private.txt(e, 'name'), u.email, private.txt(e, 'phone') from auth.users u where u.id = c.new_id;
  perform private.need(found, 'The sign-in for this account was not made. Try again.');
  return c.new_id;
end $$;

-- As before, without the split of litres into credit, card and own use, which is no longer entered.
create or replace function private.close_shift(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
begin
  perform private.need(c.shift = c.row_id, 'This shift is already closed.');
  perform private.need(not exists (select 1 from public.nozzles n where n.site_id = c.site and n.status = 'active' and coalesce(
    (select r.is_final from public.meter_readings r where r.nozzle_id = n.id and r.shift_id = c.shift order by r.segment_no desc limit 1), false) is false),
    'Record a final reading for every active nozzle first.');
  perform private.need(not exists (select 1 from public.tanks t where t.site_id = c.site and t.status = 'active' and not exists (
    select 1 from public.shift_tank_dips d where d.tank_id = t.id and d.shift_id = c.shift and d.dip_litres is not null)), 'Record a dip for every tank first.');
  update public.shifts set status = 'closed', notes = private.txt(e, 'notes') where id = c.shift;
  return c.shift;
end $$;

create or replace function private.save_transaction(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare
  shown_type text := case when private.txt(e, 'expenseShift') <> '' then 'Expense' else coalesce(nullif(private.txt(e, 'type'), ''), 'Expense') end;
  kind text := replace(lower(shown_type), ' ', '_'); money numeric; account uuid; destination uuid; customer uuid; supplier uuid; owed numeric; party text := private.txt(e, 'party');
  category text := coalesce(nullif(private.txt(e, 'category'), ''), 'Other'); received date := private.day(e, 'receivedOn');
begin
  perform private.need(c.role <> 'operation_manager' or shown_type in ('Expense', 'Customer Payment', 'Customer Credit Fuel Sale'), 'Your account cannot add this type of transaction.');
  perform private.need(private.txt(e, 'expenseShift') = '' or private.ref(e, 'expenseShift') = c.shift, 'This shift is no longer open. Choose the open shift and try again.');
  perform private.check_reference(private.txt(e, 'reference'), c.org);
  if shown_type = 'Fuel Stock Receipt' then return private.save_fuel_purchase(e, c); end if;
  if shown_type = 'Customer Credit Fuel Sale' then return private.save_credit_sale(e, c); end if;
  perform private.need(kind in ('expense', 'customer_payment', 'supplier_payment', 'fuel_collection', 'transfer', 'adjustment'), 'Choose a type.');

  money := private.num(e, 'amount', 7);
  perform private.need(money > 0, 'Enter an amount greater than zero.');
  -- An expense comes off the sale, never off an account.
  if kind = 'expense' then
    perform private.need(category in ('Office', 'Maintenance', 'Bank transfer', 'JazzCash', 'Easypaisa', 'Fuel card', 'Credit card', 'QR code', 'Other'), 'Choose a type of expense.');
  else
    account := private.account_at(e, 'account', c);
  end if;
  if kind = 'fuel_collection' then
    owed := private.fuel_revenue(c.shift) - private.fuel_collected(c.shift);
    perform private.need(money <= owed, format('Collections and credit sales cannot be more than this shift''s fuel revenue. Rs %s is left.', private.shown(greatest(0, owed))));
  elsif kind = 'customer_payment' then
    -- The day the money came in. It can be a day whose shift is already closed.
    perform private.need(received is null or received <= (now() at time zone 'Asia/Karachi')::date, 'The day the money was received cannot be in the future.');
    received := coalesce(received, (select business_date from public.shifts where id = c.shift));
    customer := private.customer_at(e, c);
    select b.owed, b.name into owed, party from public.customer_balances b where b.customer_id = customer;
    perform private.need(money <= owed, format('The customer owes Rs %s. A payment cannot be more than that.', private.shown(owed)));
  elsif kind = 'supplier_payment' then
    select id into supplier from public.suppliers where organization_id = c.org and lower(name) = lower(party);
    select coalesce(sum(b.owed), 0) into owed from public.supplier_balances b where b.supplier_id = supplier;
    perform private.need(owed > 0, 'You have no unpaid credit purchases from this supplier.');
    perform private.need(money <= owed, format('You owe this supplier Rs %s. A payment cannot be more than that.', private.shown(owed)));
  elsif kind = 'transfer' then
    destination := private.account_at(e, 'destination', c);
    perform private.need(destination <> account, 'Choose two different accounts.');
  end if;
  if kind in ('supplier_payment', 'transfer') then perform private.check_funds(account, money); end if;
  insert into public.transactions (id, organization_id, site_id, shift_id, type, account_id, destination_account_id, customer_id, supplier_id, amount, method, description, reference, notes, category, received_on)
  values (c.new_id, c.org, c.site, c.shift, kind, account, destination, customer, supplier, money, case when kind = 'expense' then '' else coalesce(nullif(private.txt(e, 'method'), ''), 'Cash') end, party, private.txt(e, 'reference'), private.txt(e, 'notes'),
    case when kind = 'expense' then category else '' end, case when kind = 'customer_payment' then received end);
  return c.new_id;
end $$;

create or replace function private.save_credit_sale(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare m public.meter_readings; litres numeric := private.num(e, 'qty', 3); free numeric; customer uuid; left_over numeric;
  fuel uuid := private.ref(e, 'product'); price numeric := private.num(e, 'rate', 4);
begin
  if fuel is not null then
    -- The reading with room for these litres at the price that was picked. Without one, the one with the most left, so the message below says how much.
    select r.* into m from public.meter_readings r where r.shift_id = c.shift and r.product_id = fuel and (price = 0 or r.rate = price)
      order by r.net_litres - private.credit_litres(r.id) >= litres desc, case when r.net_litres - private.credit_litres(r.id) >= litres then r.segment_no end desc, r.net_litres - private.credit_litres(r.id) desc, r.id limit 1;
    perform private.need(m.id is not null, 'Record a meter reading for this fuel first.');
  else
    select * into m from public.meter_readings where id = private.ref(e, 'meter') and shift_id = c.shift;
    perform private.need(m.id is not null, 'Choose a meter reading from the open shift.');
  end if;
  free := m.net_litres - private.credit_litres(m.id);
  if fuel is not null then
    perform private.need(litres > 0 and litres <= free, format('Enter litres up to %s, the most one nozzle has left at this price. Add the rest as another entry.', private.shown(free)));
  end if;
  perform private.need(litres > 0 and litres <= free, format('Enter litres up to %s, the amount left on this reading.', private.shown(free)));
  left_over := private.fuel_revenue(c.shift) - private.fuel_collected(c.shift);
  perform private.need(litres * m.rate <= left_over, format('Collections and credit sales cannot be more than this shift''s fuel revenue. Rs %s is left.', private.shown(greatest(0, left_over))));
  customer := private.customer_at(e, c);
  perform private.need(private.ref(e, 'vehicle') is null or exists (select 1 from public.customer_vehicles v where v.id = private.ref(e, 'vehicle') and v.customer_id = customer and v.status = 'active'), 'Choose one of this customer''s vehicles.');
  perform private.check_credit(customer, litres * m.rate, 'This would take the customer over their credit limit.');
  insert into public.fuel_credit_sales (id, organization_id, site_id, shift_id, customer_id, vehicle_id, meter_reading_id, litres, rate, reference, notes)
  values (c.new_id, c.org, c.site, c.shift, customer, private.ref(e, 'vehicle'), m.id, litres, m.rate, private.txt(e, 'reference'), private.txt(e, 'notes'));
  return c.new_id;
end $$;

-- As before, with the type of an expense, the product of a credit sale, and the day a payment came in.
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
    -- Waiting for an answer, or answered in the last three days.
    'deleteRequests', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'organizationId', r.organization_id, 'site', s.name, 'shift', r.shift_id, 'date', h.business_date, 'status', initcap(r.status),
      'reason', r.reason, 'answer', r.answer, 'by', private.name_of(r.created_by), 'decidedBy', private.name_of(r.decided_by)) order by r.created_at desc), '[]')
      from public.shift_delete_requests r join public.shifts h on h.id = r.shift_id join public.sites s on s.id = r.site_id
      where r.organization_id = org and (r.status = 'waiting' or r.decided_at > now() - interval '3 days'))
  );
end $$;
