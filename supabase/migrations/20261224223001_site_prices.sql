-- Each site can have its own price, and a Site Manager changes the price at their own site.
-- products.price is the price for every site without its own. site_prices holds the ones that differ.

create table public.site_prices (
  organization_id uuid not null,
  site_id         uuid not null,
  product_id      uuid not null,
  price           numeric(12,4) not null check (price > 0),
  created_at      timestamptz not null default now(),
  primary key (site_id, product_id),
  foreign key (organization_id, site_id) references public.sites (organization_id, id),
  foreign key (organization_id, product_id) references public.products (organization_id, id)
);
create index site_prices_product_idx on public.site_prices (organization_id, product_id);

-- Empty on the first price and on changes made before sites had their own.
alter table public.product_prices add column site_id uuid, add foreign key (organization_id, site_id) references public.sites (organization_id, id);
create index product_prices_site_idx on public.product_prices (organization_id, site_id);

-- Who can see what: as in the access migration. A manager sees their own site's price and its history.
alter table public.site_prices enable row level security;
revoke all on public.site_prices from anon, authenticated;
grant select on public.site_prices to authenticated, service_role;
create policy see on public.site_prices for select to authenticated using ((select private.my_role()) = 'super_admin'
  or (organization_id = (select private.my_org_id()) and ((select private.my_role()) = 'admin' or site_id = (select private.my_site_id()))));
drop policy see on public.product_prices;
create policy see on public.product_prices for select to authenticated using ((select private.my_role()) = 'super_admin'
  or (organization_id = (select private.my_org_id()) and ((select private.my_role()) = 'admin' or site_id is null or site_id = (select private.my_site_id()))));

create function private.price_at(product uuid, site uuid) returns numeric language sql stable set search_path = '' as $$
  select coalesce((select x.price from public.site_prices x where x.product_id = p.id and x.site_id = site), p.price) from public.products p where p.id = product $$;
revoke execute on function private.price_at(uuid, uuid) from public, anon, authenticated;

-- The price in use follows the history: a site's line sets that site's price, a line without a site sets the shared one.
create or replace function private.apply_price() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_when = 'BEFORE' then
    perform 1 from public.products p where p.id = new.product_id for update;
    if exists (select 1 from public.product_prices h where h.product_id = new.product_id) then new.previous_price := private.price_at(new.product_id, new.site_id); end if;
    return new;
  end if;
  if new.site_id is null then
    update public.products set price = new.price where id = new.product_id and price <> new.price;
  else
    insert into public.site_prices (organization_id, site_id, product_id, price) values (new.organization_id, new.site_id, new.product_id, new.price)
    on conflict (site_id, product_id) do update set price = excluded.price;
  end if;
  return new;
end $$;

-- As before, but for one site or all of them.
create or replace function private.save_price(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare
  p public.products; new_price numeric := private.num(e, 'newprice', 4); n record; last public.meter_readings; figure numeric; meter numeric; current_price numeric;
  -- Which site. Empty means every site of the organization. A manager's own site always wins over what the form says.
  asked text := coalesce(private.txt(e, 'priceSite'), ''); place uuid; station record; entry uuid := c.new_id;
begin
  select * into p from public.products where id = c.row_id for update;
  perform private.need(new_price > 0, 'Enter a price greater than zero.');
  if c.role = 'operation_manager' then place := private.my_site_id(); perform private.need(place is not null, 'Choose a site.');
  elsif asked not in ('', 'All Sites') then
    select id into place from public.sites where organization_id = p.organization_id and name = asked and status = 'active';
    perform private.need(place is not null, 'Choose a site.');
  end if;
  for n in select z.*, s.id as shift, si.name as site_name, t.name as tank_name from public.nozzles z
           join public.shifts s on s.site_id = z.site_id and s.status = 'open' join public.sites si on si.id = z.site_id join public.tanks t on t.id = z.tank_id
           where z.product_id = p.id and z.status = 'active' and (place is null or z.site_id = place) order by z.id loop
    current_price := private.price_at(p.id, n.site_id);
    select * into last from public.meter_readings r where r.nozzle_id = n.id and r.shift_id = n.shift order by segment_no desc limit 1;
    meter := coalesce(last.closing_meter, private.meter_before(n.id, n.shift));
    perform private.need(e ? ('snap_' || n.id), format('Enter the reading for %s at %s.', n.name, n.site_name));
    figure := private.num(e, 'snap_' || n.id, 3);
    perform private.need(figure >= meter, format('The reading for %s at %s cannot be below its current meter.', n.name, n.site_name));
    if last.id is not null then
      update public.meter_readings set closing_meter = figure, is_final = true where id = last.id;
    else
      insert into public.meter_readings (organization_id, site_id, shift_id, nozzle_id, tank_id, product_id, segment_no, opening_meter, closing_meter, rate, is_final)
      values (n.organization_id, n.site_id, n.shift, n.id, n.tank_id, p.id, 1, meter, figure, current_price, true);
    end if;
    insert into public.meter_readings (organization_id, site_id, shift_id, nozzle_id, tank_id, product_id, segment_no, opening_meter, closing_meter, rate)
    values (n.organization_id, n.site_id, n.shift, n.id, n.tank_id, p.id, coalesce(last.segment_no, 1) + 1, figure, figure, new_price);
    perform private.need(private.tank_expected(n.tank_id, n.shift) >= 0, format('The reading for %s at %s is more than the fuel left in %s.', n.name, n.site_name, n.tank_name));
  end loop;
  -- One line of history per site, each with that site's own old price.
  for station in select id from public.sites where organization_id = p.organization_id and (place is null or id = place) order by created_at, id loop
    insert into public.product_prices (id, organization_id, site_id, product_id, price, reason) values (entry, p.organization_id, station.id, p.id, new_price, private.txt(e, 'notes'));
    entry := gen_random_uuid();
  end loop;
  if place is null then
    update public.products set price = new_price where id = p.id and price <> new_price;
    delete from public.site_prices where product_id = p.id;
  end if;
  return p.id;
end $$;

-- As before, with the price of the site.
create or replace function private.save_reading(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare
  n public.nozzles; t public.tanks; last public.meter_readings; opening numeric;
  closing numeric := private.num(e, 'closing', 3); testing numeric := private.num(e, 'testing', 3); sold numeric; available numeric; on_credit numeric := 0; result uuid;
begin
  select * into n from public.nozzles where id = c.row_id for update;
  select * into t from public.tanks where id = n.tank_id;
  perform private.need(n.status = 'active', 'Turn on this nozzle first.');
  select * into last from public.meter_readings where nozzle_id = n.id and shift_id = c.shift order by segment_no desc limit 1;
  opening := coalesce(last.opening_meter, private.meter_before(n.id, c.shift));
  perform private.need(closing >= opening, 'The closing meter cannot be below the opening meter.');
  perform private.need(testing <= closing - opening, 'Testing litres cannot be more than the litres pumped.');
  sold := closing - opening - testing;
  available := private.tank_expected(t.id, c.shift) + coalesce(last.net_litres, 0);
  perform private.need(sold <= available, format('This is more than the %s L left in %s. Check the reading, or record the delivery first.', private.shown(available), t.name));
  if last.id is not null then
    on_credit := private.credit_litres(last.id);
    perform private.need(sold >= on_credit, format('%s L from this reading is already sold on credit, so it cannot go below that.', private.shown(on_credit)));
    update public.meter_readings set closing_meter = closing, testing_litres = testing, is_final = true where id = last.id returning id into result;
    perform private.need(private.fuel_collected(c.shift) <= private.fuel_revenue(c.shift), 'More money is already recorded from this shift''s fuel than this reading allows. Void a collection first, or check the reading.');
    return result;
  end if;
  insert into public.meter_readings (id, organization_id, site_id, shift_id, nozzle_id, tank_id, product_id, opening_meter, closing_meter, testing_litres, rate, is_final)
  values (c.new_id, c.org, c.site, c.shift, n.id, t.id, n.product_id, opening, closing, testing, private.price_at(n.product_id, c.site), true);
  return c.new_id;
end $$;

create or replace function private.save_lubricant_sale(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare p public.products; qty numeric := private.num(e, 'qty', 0); stock bigint; on_credit boolean := private.txt(e, 'method') = 'Credit'; customer uuid; price numeric;
begin
  select * into p from public.products where id = private.ref(e, 'product') and organization_id = c.org and category = 'lubricant' and status = 'active';
  perform private.need(p.id is not null, 'Choose a product.');
  price := private.price_at(p.id, c.site);
  perform private.need(qty > 0, 'Enter a whole number of packs.');
  select coalesce(sum(packs), 0) into stock from public.lubricant_stock where site_id = c.site and product_id = p.id;
  perform private.need(qty <= stock, format('Only %s in stock at this site.', stock));
  if on_credit then
    customer := private.customer_at(e, c);
    perform private.check_credit(customer, qty * price, 'This sale would take the customer over their credit limit.');
  end if;
  insert into public.lubricant_sales (id, organization_id, site_id, shift_id, product_id, packs, rate, method, account_id, customer_id, notes)
  values (c.new_id, c.org, c.site, c.shift, p.id, qty, price, coalesce(nullif(private.txt(e, 'method'), ''), 'Cash'), case when not on_credit then private.account_at(e, 'account', c) end, customer, private.txt(e, 'notes'));
  return c.new_id;
end $$;

-- As before, with Price open to managers. The products belong to the organization, so save_price() limits a manager to their own site.
create or replace function private.save(kind text, e jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c private.context; t text; found_org uuid; found_site uuid; problem text; result uuid;
  for_managers constant text[] := '{Open shift,Close shift,Reading,DIP,Tank,Delete tank,Nozzle,Transaction,Receipt,Sales split,Sale,NFR,Rent payment,Profile,Password,Status,Price}';
  for_admins constant text[] := for_managers || '{Reopen,Void,Product,Customer,Vehicle,Account,Facility,Reset password}'::text[];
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
  elsif kind = any ('{Price,Vehicle,Delete tank,DIP,Reading,Close shift,Reopen,Sales split,Rent payment,Void,Reset password,Status}'::text[]) then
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

  if kind = any ('{Tank,Nozzle,Customer,Account,Facility}'::text[]) and c.site is null then perform private.fail('Choose a site.'); end if;
  if kind = any ('{Reading,DIP,Sale,NFR,Rent payment,Transaction,Void,Receipt}'::text[]) and c.shift is null then perform private.fail('Open a shift for this site first.'); end if;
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
    when 'Reading' then private.save_reading(e, c) when 'DIP' then private.save_dip(e, c) when 'Sales split' then private.save_split(e, c)
    when 'Receipt' then private.save_receipt(e, c) when 'Sale' then private.save_lubricant_sale(e, c) when 'NFR' then private.save_rent_bill(e, c)
    when 'Rent payment' then private.save_rent_payment(e, c) when 'Transaction' then private.save_transaction(e, c) when 'Void' then private.void_entry(e, c)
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

-- As before, with each product's price per site, the site of each price change, and each tank's opening stock in every shift (for the daily report).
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
      left join lateral (select x.opening_litres from public.shift_tank_dips x join public.shifts h on h.id = x.shift_id where x.tank_id = t.id order by h.business_date desc, h.opened_at desc limit 1) d on true
      where t.organization_id = org),
    'nozzles', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'organizationId', n.organization_id, 'site', s.name, 'name', n.name, 'tank', n.tank_id, 'product', n.product_id,
      'opening', coalesce(r.meter, n.opening_meter), 'status', initcap(n.status)) order by n.created_at), '[]')
      from public.nozzles n join public.sites s on s.id = n.site_id
      left join lateral (select x.closing_meter as meter from public.meter_readings x join public.shifts h on h.id = x.shift_id where x.nozzle_id = n.id and h.status = 'closed'
        order by h.business_date desc, h.opened_at desc, x.segment_no desc limit 1) r on true
      where n.organization_id = org),
    'shifts', (select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'organizationId', h.organization_id, 'site', s.name, 'date', h.business_date, 'start', h.opened_at, 'end', h.closed_at,
      'status', initcap(h.status), 'manager', h.operator_name, 'notes', h.notes, 'dips', coalesce(d.dips, '{}'), 'dipsMm', coalesce(d.dips_mm, '{}'), 'stockOpening', coalesce(o.litres, '{}')) order by h.business_date desc, h.opened_at desc), '[]')
      from public.shifts h join public.sites s on s.id = h.site_id
      left join (select x.shift_id, jsonb_object_agg(x.tank_id, x.dip_litres) as dips, jsonb_object_agg(x.tank_id, x.dip_mm) filter (where x.dip_mm is not null) as dips_mm from public.shift_tank_dips x where x.dip_litres is not null group by x.shift_id) d on d.shift_id = h.id
      left join (select x.shift_id, jsonb_object_agg(x.tank_id, x.opening_litres) as litres from public.shift_tank_dips x group by x.shift_id) o on o.shift_id = h.id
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
    'priceHistory', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'organizationId', p.organization_id, 'product', p.product_id, 'site', coalesce(s.name, 'All sites'), 'old', p.previous_price, 'price', p.price,
      'at', to_char(p.effective_at at time zone 'Asia/Karachi', 'DD/MM/YYYY, HH24:MI'), 'reason', p.reason) order by p.effective_at desc), '[]')
      from public.product_prices p left join public.sites s on s.id = p.site_id where p.organization_id = org and p.previous_price is not null)
  );
end $$;
