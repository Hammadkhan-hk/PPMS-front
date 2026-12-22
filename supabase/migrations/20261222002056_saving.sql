-- Every change to PPMS goes through public.save(kind, entry). It checks who is asking and the rules that span
-- several tables, then saves everything together or nothing at all.
--   kind   the form's name, the same names as in src/lib/api/permissions.ts
--   entry  what was typed, plus: row (the record being edited), newId (id for a new record), site, organizationId

create type private.context as (
  user_id uuid, role text, org uuid, site uuid, shift uuid,
  row_id uuid,  -- the record being changed
  new_id uuid   -- the id a new record will get
);

create function private.fail(message text) returns void language plpgsql set search_path = '' as $$
begin raise exception '%', message using errcode = 'P0001'; end $$;
create function private.need(ok boolean, message text) returns void language plpgsql set search_path = '' as $$
begin if ok is not true then raise exception '%', message using errcode = 'P0001'; end if; end $$;

create function private.txt(e jsonb, key text) returns text language sql immutable set search_path = '' as $$
  select btrim(coalesce(e ->> key, '')) $$;
create function private.ref(e jsonb, key text) returns uuid language plpgsql immutable set search_path = '' as $$
begin return nullif(btrim(coalesce(e ->> key, '')), '')::uuid;
exception when invalid_text_representation then return null; end $$;
-- A number of zero or more. Refuses extra decimals instead of rounding them away.
create function private.num(e jsonb, key text, decimals integer) returns numeric language plpgsql immutable set search_path = '' as $$
declare v numeric;
begin
  begin v := coalesce(e ->> key, '0')::numeric; exception when others then v := null; end;
  if v is null or v < 0 or v >= 1e12 or v = 'NaN' then
    raise exception 'Enter a valid number in every amount field.' using errcode = 'P0001';
  end if;
  if scale(trim_scale(v)) > decimals then
    raise exception 'Use at most % decimal places in %.', decimals, v using errcode = 'P0001';
  end if;
  return v;
end $$;
create function private.day(e jsonb, key text) returns date language plpgsql stable set search_path = '' as $$
begin return nullif(btrim(coalesce(e ->> key, '')), '')::date;
exception when others then raise exception 'Enter a valid date.' using errcode = 'P0001'; end $$;
create function private.clock(e jsonb, key text) returns time language plpgsql immutable set search_path = '' as $$
begin return nullif(btrim(coalesce(e ->> key, '')), '')::time;
exception when others then raise exception 'Enter a valid time.' using errcode = 'P0001'; end $$;
create function private.shown(n numeric) returns text language sql immutable set search_path = '' as $$
  select trim(to_char(trunc(n), 'FM999,999,999,999,990')) || case when scale(trim_scale(n)) > 0 then substr(trim_scale(abs(n) - trunc(abs(n)))::text, 2) else '' end $$;

-- Figures the rules need --------------------------------------------------------------------------------------------

create function private.meter_before(nozzle uuid, shift uuid) returns numeric language sql stable set search_path = '' as $$
  select coalesce((select r.closing_meter from public.meter_readings r join public.shifts s on s.id = r.shift_id
                   where r.nozzle_id = nozzle and s.id is distinct from shift
                   order by s.business_date desc, s.opened_at desc, r.segment_no desc limit 1),
                  (select n.opening_meter from public.nozzles n where n.id = nozzle)) $$;
create function private.tank_before(tank uuid, shift uuid) returns numeric language sql stable set search_path = '' as $$
  select coalesce((select d.dip_litres from public.shift_tank_dips d join public.shifts s on s.id = d.shift_id
                   where d.tank_id = tank and d.dip_litres is not null and s.id is distinct from shift
                   order by s.business_date desc, s.opened_at desc limit 1),
                  (select t.opening_litres from public.tanks t where t.id = tank)) $$;
create function private.tank_expected(tank uuid, shift uuid) returns numeric language sql stable set search_path = '' as $$
  select coalesce((select d.opening_litres from public.shift_tank_dips d where d.tank_id = tank and d.shift_id = shift), private.tank_before(tank, shift))
    + coalesce((select sum(f.received_litres) from public.fuel_deliveries f where f.tank_id = tank and f.shift_id = shift and f.status = 'posted'), 0)
    - coalesce((select sum(r.net_litres) from public.meter_readings r where r.tank_id = tank and r.shift_id = shift), 0) $$;
create function private.credit_litres(reading uuid) returns numeric language sql stable set search_path = '' as $$
  select coalesce(sum(litres), 0) from public.fuel_credit_sales where meter_reading_id = reading and status = 'posted' $$;
create function private.fuel_revenue(shift uuid) returns numeric language sql stable set search_path = '' as $$
  select coalesce(sum(amount), 0) from public.meter_readings where shift_id = shift $$;
create function private.fuel_collected(shift uuid) returns numeric language sql stable set search_path = '' as $$
  select coalesce((select sum(amount) from public.transactions where shift_id = shift and type = 'fuel_collection' and status = 'posted'), 0)
       + coalesce((select sum(amount) from public.fuel_credit_sales where shift_id = shift and status = 'posted'), 0) $$;

create function private.account_at(e jsonb, key text, c private.context) returns uuid language plpgsql stable set search_path = '' as $$
declare v uuid;
begin
  select id into v from public.accounts where id = private.ref(e, key) and site_id = c.site and status = 'active';
  perform private.need(v is not null, 'Choose an active account at this site.');
  return v;
end $$;
create function private.customer_at(e jsonb, c private.context) returns uuid language plpgsql stable set search_path = '' as $$
declare v uuid;
begin
  select id into v from public.customers where id = private.ref(e, 'customer') and site_id = c.site and status = 'active';
  perform private.need(v is not null, 'Choose an active customer at this site.');
  return v;
end $$;
create function private.check_credit(customer uuid, extra numeric, message text) returns void language plpgsql stable set search_path = '' as $$
begin perform private.need((select owed + extra <= credit_limit from public.customer_balances where customer_id = customer), message); end $$;
create function private.check_funds(account uuid, amount numeric) returns void language plpgsql stable set search_path = '' as $$
declare b record;
begin
  select name, balance into b from public.account_balances where account_id = account;
  perform private.need(b.balance >= amount, format('%s only has Rs %s.', b.name, private.shown(b.balance)));
end $$;
create function private.check_reference(reference text, org uuid) returns void language plpgsql stable set search_path = '' as $$
begin
  perform private.need(reference <> '' and not exists (
    select 1 from public.transactions t where t.organization_id = org and lower(t.reference) = lower($1) and t.status = 'posted' union all
    select 1 from public.fuel_credit_sales t where t.organization_id = org and lower(t.reference) = lower($1) and t.status = 'posted' union all
    select 1 from public.supplier_bills t where t.organization_id = org and lower(t.reference) = lower($1) and t.status = 'posted'),
    'This reference is already used. Enter a different one.');
end $$;
-- Finds the supplier by name, or adds it.
create function private.supplier_named(supplier text, org uuid) returns uuid language plpgsql set search_path = '' as $$
declare v uuid;
begin
  perform private.need(supplier <> '', 'Enter the supplier.');
  select id into v from public.suppliers where organization_id = org and lower(name) = lower(supplier);
  if v is null then insert into public.suppliers (organization_id, name) values (org, supplier) returning id into v; end if;
  return v;
end $$;

-- Whose password and status this person may change. With no target: may they add users at all?
create function private.may_manage_user(target uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(case private.my_role()
    when 'super_admin' then target is null or exists (select 1 from public.profiles p where p.id = target and p.role <> 'super_admin')
    when 'admin' then exists (select 1 from public.profiles p where p.id = target and p.role = 'operation_manager' and p.organization_id = private.my_org_id())
  end, false) $$;

-- Setup: organizations, sites, users, products, customers, accounts, facilities, tanks and nozzles ----------------------

create function private.check_email(e jsonb, own uuid) returns void language plpgsql stable set search_path = '' as $$
begin
  perform private.need(not exists (select 1 from public.profiles p where lower(p.email) = lower(private.txt(e, 'email')) and p.id is distinct from own), 'Another account already uses this email.');
end $$;

create function private.save_organization(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
begin
  perform private.need(private.txt(e, 'name') <> '', 'Enter an organization name.');
  if c.row_id is not null then
    update public.organizations set name = private.txt(e, 'name'), status = coalesce(nullif(lower(private.txt(e, 'status')), ''), status) where id = c.row_id;
    return c.row_id;
  end if;
  perform private.need(private.txt(e, 'siteName') <> '', 'Enter a site name.');
  insert into public.organizations (id, name) values (c.new_id, private.txt(e, 'name'));
  insert into public.sites (organization_id, name) values (c.new_id, private.txt(e, 'siteName'));
  return c.new_id;
end $$;

create function private.save_site(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare opens time := coalesce(private.clock(e, 'start'), '07:00');
begin
  if c.row_id is not null then
    update public.sites set address = private.txt(e, 'address'), day_starts_at = opens where id = c.row_id;
    return c.row_id;
  end if;
  -- The site field holds the new name here.
  perform private.need(private.txt(e, 'site') <> '', 'Enter a site name.');
  insert into public.sites (id, organization_id, name, address, day_starts_at) values (c.new_id, c.org, private.txt(e, 'site'), private.txt(e, 'address'), opens);
  return c.new_id;
end $$;

-- The sign-in itself is made first, by the manage-user Edge Function. This adds the person's role and place.
create function private.save_user(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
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
  insert into public.profiles (id, organization_id, site_id, role, full_name, email, phone)
  select u.id, o, s, r, private.txt(e, 'name'), u.email, private.txt(e, 'phone') from auth.users u where u.id = c.new_id;
  perform private.need(found, 'The sign-in for this account was not made. Try again.');
  return c.new_id;
end $$;

create function private.save_profile(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
begin
  perform private.need(private.txt(e, 'name') <> '', 'Enter your name.');
  perform private.check_email(e, c.user_id);
  update public.profiles set full_name = private.txt(e, 'name'), phone = private.txt(e, 'phone') where id = c.user_id;
  return c.user_id;
end $$;

-- Passwords live in Supabase Auth. This notes the change in the history and, for someone else, ends their open sessions.
create function private.note_password(target uuid, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare p public.profiles;
begin
  select * into p from public.profiles where id = target;
  if target <> c.user_id then
    perform private.need(private.may_manage_user(target), 'You cannot change this account.');
    delete from auth.sessions where user_id = target;
  end if;
  insert into public.audit_log (organization_id, site_id, actor_id, actor_name, action, table_name, record_id, reason, new_values)
  values (p.organization_id, p.site_id, c.user_id, (select full_name from public.profiles where id = c.user_id), 'update', 'profiles', target, 'Password changed', jsonb_build_object('full_name', p.full_name));
  return target;
end $$;

create function private.save_product(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare
  p public.products; packs numeric; kind text := private.txt(e, 'type');
begin
  perform private.need(private.txt(e, 'name') <> '' and private.txt(e, 'code') <> '', 'Enter a name and a code.');
  if c.row_id is not null then
    update public.products set name = private.txt(e, 'name'), code = private.txt(e, 'code'), brand = private.txt(e, 'brand'), pack_size = private.txt(e, 'pack'), notes = private.txt(e, 'notes')
    where id = c.row_id returning * into p;
  else
    perform private.need(kind in ('Petrol', 'Diesel', 'Lubricant'), 'Choose what kind of product this is.');
    perform private.need(private.num(e, 'price', 4) > 0, 'Enter a price greater than zero.');
    insert into public.products (id, organization_id, category, fuel_type, name, code, brand, pack_size, price, notes)
    values (c.new_id, c.org, case kind when 'Lubricant' then 'lubricant' else 'fuel' end, case when kind <> 'Lubricant' then lower(kind) end,
      private.txt(e, 'name'), private.txt(e, 'code'), private.txt(e, 'brand'), private.txt(e, 'pack'), private.num(e, 'price', 4), private.txt(e, 'notes'))
    returning * into p;
  end if;
  -- Packs in stock are counted per site. The change from the figure on screen is saved as a correction.
  if p.category = 'lubricant' and private.txt(e, 'stock') <> '' then
    packs := private.num(e, 'stock', 0) - private.num(e, 'stockWas', 0);
    if packs <> 0 then
      perform private.need(c.site is not null, 'Choose the site this stock is at.');
      insert into public.lubricant_adjustments (organization_id, site_id, product_id, packs, kind, reason)
      values (c.org, c.site, p.id, packs, case when c.row_id is null then 'opening' else 'correction' end,
        coalesce(nullif(private.txt(e, 'notes'), ''), case when c.row_id is null then 'Opening stock' else 'Stock corrected' end));
      perform private.need(coalesce((select l.packs from public.lubricant_stock l where l.site_id = c.site and l.product_id = p.id), 0) >= 0, 'This would take the stock below zero.');
    end if;
  end if;
  return p.id;
end $$;

-- Fuel already sold in an open shift keeps the old price. The new price starts from the meter figure given here.
create function private.save_price(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare
  p public.products; new_price numeric := private.num(e, 'newprice', 4); n record; last public.meter_readings; figure numeric; meter numeric;
begin
  select * into p from public.products where id = c.row_id for update;
  perform private.need(new_price > 0, 'Enter a price greater than zero.');
  for n in select z.*, s.id as shift, si.name as site_name, t.name as tank_name from public.nozzles z
           join public.shifts s on s.site_id = z.site_id and s.status = 'open' join public.sites si on si.id = z.site_id join public.tanks t on t.id = z.tank_id
           where z.product_id = p.id and z.status = 'active' order by z.id loop
    select * into last from public.meter_readings r where r.nozzle_id = n.id and r.shift_id = n.shift order by segment_no desc limit 1;
    meter := coalesce(last.closing_meter, private.meter_before(n.id, n.shift));
    perform private.need(e ? ('snap_' || n.id), format('Enter the reading for %s at %s.', n.name, n.site_name));
    figure := private.num(e, 'snap_' || n.id, 3);
    perform private.need(figure >= meter, format('The reading for %s at %s cannot be below its current meter.', n.name, n.site_name));
    if last.id is not null then
      update public.meter_readings set closing_meter = figure, is_final = true where id = last.id;
    else
      insert into public.meter_readings (organization_id, site_id, shift_id, nozzle_id, tank_id, product_id, segment_no, opening_meter, closing_meter, rate, is_final)
      values (n.organization_id, n.site_id, n.shift, n.id, n.tank_id, p.id, 1, meter, figure, p.price, true);
    end if;
    insert into public.meter_readings (organization_id, site_id, shift_id, nozzle_id, tank_id, product_id, segment_no, opening_meter, closing_meter, rate)
    values (n.organization_id, n.site_id, n.shift, n.id, n.tank_id, p.id, coalesce(last.segment_no, 1) + 1, figure, figure, new_price);
    perform private.need(private.tank_expected(n.tank_id, n.shift) >= 0, format('The reading for %s at %s is more than the fuel left in %s.', n.name, n.site_name, n.tank_name));
  end loop;
  insert into public.product_prices (id, organization_id, product_id, price, reason) values (c.new_id, p.organization_id, p.id, new_price, private.txt(e, 'notes'));
  return p.id;
end $$;

create function private.save_customer(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
begin
  perform private.need(private.txt(e, 'name') <> '', 'Enter the customer''s name.');
  if c.row_id is not null then
    update public.customers set name = private.txt(e, 'name'), contact_name = private.txt(e, 'contact'), phone = private.txt(e, 'phone'),
      credit_limit = private.num(e, 'limit', 7), terms_days = private.num(e, 'terms', 0), notes = private.txt(e, 'notes') where id = c.row_id;
    return c.row_id;
  end if;
  insert into public.customers (id, organization_id, site_id, name, contact_name, phone, credit_limit, terms_days, opening_balance, notes)
  values (c.new_id, c.org, c.site, private.txt(e, 'name'), private.txt(e, 'contact'), private.txt(e, 'phone'), private.num(e, 'limit', 7), private.num(e, 'terms', 0), private.num(e, 'opening', 7), private.txt(e, 'notes'));
  return c.new_id;
end $$;

create function private.save_vehicle(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
begin
  perform private.need(private.txt(e, 'registration') <> '', 'Enter the registration number.');
  insert into public.customer_vehicles (id, organization_id, site_id, customer_id, registration, vehicle_type, driver_name, phone)
  values (c.new_id, c.org, c.site, c.row_id, private.txt(e, 'registration'), private.txt(e, 'type'), private.txt(e, 'driver'), private.txt(e, 'phone'));
  return c.row_id;
end $$;

create function private.save_account(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare kind text := lower(private.txt(e, 'type'));
begin
  perform private.need(private.txt(e, 'name') <> '', 'Enter the account name.');
  perform private.need(kind in ('cash', 'bank'), 'Choose cash or bank.');
  if c.row_id is not null then
    update public.accounts set name = private.txt(e, 'name'), type = kind, bank_name = private.txt(e, 'bank'), account_number = private.txt(e, 'number') where id = c.row_id;
    return c.row_id;
  end if;
  insert into public.accounts (id, organization_id, site_id, name, type, bank_name, account_number, opening_balance)
  values (c.new_id, c.org, c.site, private.txt(e, 'name'), kind, private.txt(e, 'bank'), private.txt(e, 'number'), private.num(e, 'opening', 7));
  return c.new_id;
end $$;

create function private.save_facility(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare starts date := private.day(e, 'start'); ends date := private.day(e, 'end'); due numeric := private.num(e, 'due', 0);
begin
  perform private.need(private.txt(e, 'name') <> '', 'Enter the facility name.');
  perform private.need(ends is null or starts is null or ends >= starts, 'The agreement cannot end before it starts.');
  perform private.need(due between 1 and 31, 'The rent due day must be between 1 and 31.');
  if c.row_id is not null then
    update public.facilities set name = private.txt(e, 'name'), type = private.txt(e, 'type'), tenant_name = private.txt(e, 'tenant'), monthly_rent = private.num(e, 'rent', 7),
      agreement_start = starts, agreement_end = ends, rent_due_day = due, notes = private.txt(e, 'notes') where id = c.row_id;
    return c.row_id;
  end if;
  insert into public.facilities (id, organization_id, site_id, name, type, tenant_name, monthly_rent, agreement_start, agreement_end, rent_due_day, notes)
  values (c.new_id, c.org, c.site, private.txt(e, 'name'), private.txt(e, 'type'), private.txt(e, 'tenant'), private.num(e, 'rent', 7), starts, ends, due, private.txt(e, 'notes'));
  return c.new_id;
end $$;

create function private.save_tank(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare
  t public.tanks; used boolean; size numeric := private.num(e, 'capacity', 3); stock numeric := private.num(e, 'opening', 3); fuel uuid := private.ref(e, 'product');
begin
  perform private.need(private.txt(e, 'name') <> '', 'Enter a tank name.');
  if c.row_id is not null then select * into t from public.tanks where id = c.row_id for update; used := private.tank_used(t.id); end if;
  if used then stock := t.opening_litres; fuel := t.product_id; end if;
  perform private.need(size > 0 and stock <= size, 'Enter a capacity above zero, and an opening stock that fits in the tank.');
  perform private.need(exists (select 1 from public.products p where p.id = fuel and p.organization_id = c.org and p.category = 'fuel' and (p.status = 'active' or p.id = t.product_id)), 'Select a site and fuel product.');
  if t.id is not null then
    if used and size < t.capacity_litres then
      perform private.need(size >= greatest(private.tank_expected(t.id, c.shift),
        (select d.dip_litres from public.shift_tank_dips d where d.tank_id = t.id and d.shift_id = c.shift)), 'The tank holds more fuel than this. Enter a larger capacity.');
    end if;
    update public.tanks set name = private.txt(e, 'name'), capacity_litres = size, opening_litres = stock, product_id = fuel where id = t.id;
    if not used then update public.shift_tank_dips set opening_litres = stock where tank_id = t.id and shift_id = c.shift; end if;
    return t.id;
  end if;
  insert into public.tanks (id, organization_id, site_id, product_id, name, capacity_litres, opening_litres) values (c.new_id, c.org, c.site, fuel, private.txt(e, 'name'), size, stock);
  if c.shift is not null then
    insert into public.shift_tank_dips (organization_id, site_id, shift_id, tank_id, opening_litres) values (c.org, c.site, c.shift, c.new_id, stock);
  end if;
  return c.new_id;
end $$;

create function private.delete_tank(c private.context) returns uuid language plpgsql set search_path = '' as $$
begin
  perform private.need(not private.tank_used(c.row_id), 'This tank has a nozzle or past records linked to it.');
  delete from public.shift_tank_dips where tank_id = c.row_id;
  delete from public.tanks where id = c.row_id;
  return c.row_id;
end $$;

create function private.save_nozzle(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare n public.nozzles; t public.tanks; used boolean;
begin
  perform private.need(private.txt(e, 'name') <> '', 'Enter the nozzle name.');
  select * into t from public.tanks where id = private.ref(e, 'tank') and site_id = c.site;
  perform private.need(t.id is not null, 'Choose a tank at this site.');
  if c.row_id is null then
    insert into public.nozzles (id, organization_id, site_id, tank_id, product_id, name, opening_meter)
    values (c.new_id, c.org, c.site, t.id, t.product_id, private.txt(e, 'name'), private.num(e, 'opening', 3));
    return c.new_id;
  end if;
  select * into n from public.nozzles where id = c.row_id for update;
  used := exists (select 1 from public.meter_readings r where r.nozzle_id = n.id);
  perform private.need(t.id = n.tank_id or not exists (select 1 from public.meter_readings r where r.nozzle_id = n.id and r.shift_id = c.shift),
    'Close the current shift before moving this nozzle to another tank.');
  update public.nozzles set name = private.txt(e, 'name'), tank_id = t.id, product_id = t.product_id,
    opening_meter = case when used then n.opening_meter else private.num(e, 'opening', 3) end where id = n.id;
  return n.id;
end $$;

create function private.save_status(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare t text := case private.txt(e, 'table') when 'users' then 'profiles' else private.txt(e, 'table') end;
begin
  execute format('update public.%I set status = $1 where id = $2', t) using case when (e ->> 'active')::boolean then 'active' else 'inactive' end, c.row_id;
  return c.row_id;
end $$;

-- Shifts ------------------------------------------------------------------------------------------------------------

create function private.open_shift(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare d date := private.day(e, 'businessDate');
begin
  perform private.need(c.shift is null, 'This site already has an open shift.');
  perform private.need(c.site is not null, 'Choose a site.');
  perform private.need(d is not null, 'Enter the shift date.');
  insert into public.shifts (id, organization_id, site_id, business_date, operator_name) values (c.new_id, c.org, c.site, d, coalesce(
    (select full_name from public.profiles where id = c.user_id and role = 'operation_manager'),
    (select full_name from public.profiles where site_id = c.site and role = 'operation_manager' and status = 'active' order by created_at limit 1),
    (select full_name from public.profiles where id = c.user_id)));
  -- Stock carries on from the last measured dip. Meters carry on from their last reading.
  insert into public.shift_tank_dips (organization_id, site_id, shift_id, tank_id, opening_litres)
  select t.organization_id, t.site_id, c.new_id, t.id, private.tank_before(t.id, c.new_id) from public.tanks t where t.site_id = c.site;
  return c.new_id;
end $$;

create function private.check_split(shift uuid) returns void language plpgsql stable set search_path = '' as $$
declare bad text;
begin
  select string_agg(p.name, ', ') into bad from public.shift_sales_splits x join public.products p on p.id = x.product_id
  cross join lateral (select coalesce(sum(r.closing_meter - r.opening_meter), 0) as sold, coalesce(sum(r.testing_litres), 0) as testing
                      from public.meter_readings r where r.shift_id = x.shift_id and r.product_id = x.product_id) m
  where x.shift_id = shift and x.credit_litres + x.card_litres + coalesce(x.own_use_litres, m.testing) > m.sold;
  perform private.need(bad is null, format('Credit, card and own use add up to more than the fuel sold for %s.', bad));
end $$;

create function private.close_shift(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
begin
  perform private.need(c.shift = c.row_id, 'This shift is already closed.');
  perform private.need(not exists (select 1 from public.nozzles n where n.site_id = c.site and n.status = 'active' and coalesce(
    (select r.is_final from public.meter_readings r where r.nozzle_id = n.id and r.shift_id = c.shift order by r.segment_no desc limit 1), false) is false),
    'Record a final reading for every active nozzle first.');
  perform private.need(not exists (select 1 from public.tanks t where t.site_id = c.site and t.status = 'active' and not exists (
    select 1 from public.shift_tank_dips d where d.tank_id = t.id and d.shift_id = c.shift and d.dip_litres is not null)), 'Record a dip for every tank first.');
  perform private.check_split(c.shift);
  update public.shifts set status = 'closed', notes = private.txt(e, 'notes') where id = c.shift;
  return c.shift;
end $$;

create function private.reopen_shift(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
begin
  perform private.need(c.shift is null, 'Another shift is already open at this site.');
  update public.shifts set status = 'open', reopen_reason = private.txt(e, 'notes') where id = c.row_id;
  return c.row_id;
end $$;

create function private.save_reading(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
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
  values (c.new_id, c.org, c.site, c.shift, n.id, t.id, n.product_id, opening, closing, testing, (select price from public.products where id = n.product_id), true);
  return c.new_id;
end $$;

create function private.save_dip(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare t public.tanks; dip numeric := private.num(e, 'physical', 3);
begin
  select * into t from public.tanks where id = c.row_id;
  perform private.need(dip <= t.capacity_litres, 'This is more than the tank can hold.');
  perform private.need(abs(dip - private.tank_expected(t.id, c.shift)) <= 50 or private.txt(e, 'notes') <> '', 'The dip is more than 50 L away from the expected stock. Add a reason.');
  insert into public.shift_tank_dips (organization_id, site_id, shift_id, tank_id, opening_litres, dip_litres, reason)
  values (c.org, c.site, c.shift, t.id, private.tank_before(t.id, c.shift), dip, private.txt(e, 'notes'))
  on conflict (shift_id, tank_id) do update set dip_litres = excluded.dip_litres, reason = excluded.reason;
  return t.id;
end $$;

create function private.save_split(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare x record; testing numeric; own numeric;
begin
  perform private.need(c.shift = c.row_id, 'This shift is closed. Reopen it to change these figures.');
  for x in select key::uuid as product, value as v from jsonb_each(e -> 'split') loop
    select sum(testing_litres) into testing from public.meter_readings where shift_id = c.shift and product_id = x.product;
    perform private.need(testing is not null, 'Record a meter reading for this fuel first.');
    own := private.num(x.v, 'own', 3);
    insert into public.shift_sales_splits (organization_id, site_id, shift_id, product_id, credit_litres, card_litres, own_use_litres)
    values (c.org, c.site, c.shift, x.product, private.num(x.v, 'credit', 3), private.num(x.v, 'card', 3), nullif(own, testing))
    on conflict (shift_id, product_id) do update set credit_litres = excluded.credit_litres, card_litres = excluded.card_litres, own_use_litres = excluded.own_use_litres;
  end loop;
  perform private.check_split(c.shift);
  return c.shift;
end $$;

-- Deliveries, sales, rent and money -----------------------------------------------------------------------------------

create function private.save_receipt(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare
  p public.products; t public.tanks; supplier text := private.txt(e, 'party'); received date := private.day(e, 'date');
  product_qty numeric; required numeric; actual numeric; litres numeric;
begin
  select * into p from public.products where id = private.ref(e, 'product') and organization_id = c.org and status = 'active';
  perform private.need(p.id is not null, 'Choose an active product for this receipt.');
  perform private.need(received is not null, 'Enter the receiving date.');
  if p.category = 'lubricant' then
    perform private.need(supplier <> '' and private.txt(e, 'reference') <> '', 'Enter the supplier and delivery reference.');
    perform private.need(private.num(e, 'qty', 0) between 1 and 1000000, 'Enter a whole number of packs.');
    insert into public.lubricant_deliveries (id, organization_id, site_id, shift_id, product_id, supplier_id, received_on, packs, order_number, delivery_reference)
    values (c.new_id, c.org, c.site, c.shift, p.id, private.supplier_named(supplier, c.org), received, private.num(e, 'qty', 0), private.txt(e, 'orderRef'), private.txt(e, 'reference'));
    return c.new_id;
  end if;
  select * into t from public.tanks where id = private.ref(e, 'tank') and site_id = c.site and product_id = p.id and status = 'active';
  perform private.need(t.id is not null, 'Choose a matching destination tank.');
  perform private.need(private.txt(e, 'vehicleNumber') <> '' and private.txt(e, 'orderRef') <> '' and private.txt(e, 'invoiceNumber') <> ''
    and private.clock(e, 'arrivalTime') is not null and private.clock(e, 'dipTime') is not null, 'Enter vehicle, order and invoice numbers, arrival time and dip time.');
  product_qty := private.num(e, 'productQty', 3); required := private.num(e, 'requiredDip', 3); actual := private.num(e, 'actualDip', 3);
  perform private.need(product_qty > 0 and required > 0 and private.num(e, 'orderQty', 3) > 0, 'Enter positive product quantity, order quantity and required dip. Actual dip must be zero or greater.');
  litres := round(product_qty * actual / required, 3);
  perform private.need(private.tank_expected(t.id, c.shift) + litres <= t.capacity_litres, 'The quantity exceeds the available tank capacity.');
  insert into public.fuel_deliveries (id, organization_id, site_id, shift_id, tank_id, product_id, supplier_id, received_on, vehicle_number, order_number, invoice_number,
    delivery_reference, arrival_time, dip_time, product_litres, ordered_litres, required_dip_mm, actual_dip_mm, received_litres)
  values (c.new_id, c.org, c.site, c.shift, t.id, p.id, case when supplier <> '' then private.supplier_named(supplier, c.org) end, received, private.txt(e, 'vehicleNumber'), private.txt(e, 'orderRef'),
    private.txt(e, 'invoiceNumber'), private.txt(e, 'reference'), private.clock(e, 'arrivalTime'), private.clock(e, 'dipTime'), product_qty, private.num(e, 'orderQty', 3), required, actual, litres);
  return c.new_id;
end $$;

create function private.save_lubricant_sale(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare p public.products; qty numeric := private.num(e, 'qty', 0); stock bigint; on_credit boolean := private.txt(e, 'method') = 'Credit'; customer uuid;
begin
  select * into p from public.products where id = private.ref(e, 'product') and organization_id = c.org and category = 'lubricant' and status = 'active';
  perform private.need(p.id is not null, 'Choose a product.');
  perform private.need(qty > 0, 'Enter a whole number of packs.');
  select coalesce(sum(packs), 0) into stock from public.lubricant_stock where site_id = c.site and product_id = p.id;
  perform private.need(qty <= stock, format('Only %s in stock at this site.', stock));
  if on_credit then
    customer := private.customer_at(e, c);
    perform private.check_credit(customer, qty * p.price, 'This sale would take the customer over their credit limit.');
  end if;
  insert into public.lubricant_sales (id, organization_id, site_id, shift_id, product_id, packs, rate, method, account_id, customer_id, notes)
  values (c.new_id, c.org, c.site, c.shift, p.id, qty, p.price, coalesce(nullif(private.txt(e, 'method'), ''), 'Cash'), case when not on_credit then private.account_at(e, 'account', c) end, customer, private.txt(e, 'notes'));
  return c.new_id;
end $$;

create function private.save_rent_bill(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare f uuid; month date; billed numeric := private.num(e, 'amount', 7); received numeric := private.num(e, 'received', 7);
begin
  select id into f from public.facilities where id = private.ref(e, 'facility') and site_id = c.site and status = 'active';
  perform private.need(f is not null, 'Choose a facility at this site.');
  month := private.day(jsonb_build_object('m', nullif(private.txt(e, 'period'), '') || '-01'), 'm');
  perform private.need(month is not null, 'Choose the month.');
  perform private.need(billed > 0, 'Enter an amount greater than zero.');
  perform private.need(received <= billed, 'The amount received cannot be more than the amount billed.');
  insert into public.rent_bills (id, organization_id, site_id, shift_id, facility_id, period, amount, due_on, notes) values (c.new_id, c.org, c.site, c.shift, f, month, billed, private.day(e, 'due'), private.txt(e, 'notes'));
  if received > 0 then
    insert into public.rent_payments (organization_id, site_id, shift_id, rent_bill_id, account_id, amount) values (c.org, c.site, c.shift, c.new_id, private.account_at(e, 'account', c), received);
  end if;
  return c.new_id;
end $$;

create function private.save_rent_payment(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare paid numeric := private.num(e, 'amount', 7); owed numeric;
begin
  select b.amount - coalesce((select sum(p.amount) from public.rent_payments p where p.rent_bill_id = b.id and p.status = 'posted'), 0) into owed
  from public.rent_bills b where b.id = c.row_id and b.status = 'posted';
  perform private.need(paid > 0 and paid <= owed, format('Enter an amount up to Rs %s.', private.shown(owed)));
  insert into public.rent_payments (id, organization_id, site_id, shift_id, rent_bill_id, account_id, amount) values (c.new_id, c.org, c.site, c.shift, c.row_id, private.account_at(e, 'account', c), paid);
  return c.new_id;
end $$;

create function private.save_fuel_purchase(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare
  t public.tanks; f public.fuel_deliveries; supplier uuid; litres numeric; price numeric := private.num(e, 'rate', 4); account uuid;
begin
  if private.ref(e, 'delivery') is not null then
    -- The fuel is already in stock. This adds what it cost.
    select * into f from public.fuel_deliveries d where d.id = private.ref(e, 'delivery') and d.site_id = c.site and d.status = 'posted'
      and not exists (select 1 from public.supplier_bills b where b.fuel_delivery_id = d.id and b.status = 'posted');
    perform private.need(f.id is not null, 'Choose a delivery at this site that has no bill yet.');
    litres := f.received_litres;
    supplier := private.supplier_named(private.txt(e, 'party'), c.org);
  else
    litres := private.num(e, 'qty', 3);
    select * into t from public.tanks where id = private.ref(e, 'tank') and site_id = c.site and status = 'active';
    perform private.need(t.id is not null, 'Choose a tank at this site.');
    perform private.need(litres > 0 and price > 0, 'Enter the quantity delivered and the purchase price.');
    perform private.need(private.tank_expected(t.id, c.shift) + litres <= t.capacity_litres, 'This delivery is more than the tank can hold.');
    supplier := private.supplier_named(private.txt(e, 'party'), c.org);
    insert into public.fuel_deliveries (organization_id, site_id, shift_id, tank_id, product_id, supplier_id, received_on, delivery_reference, received_litres, without_dip)
    values (c.org, c.site, c.shift, t.id, t.product_id, supplier, (select business_date from public.shifts where id = c.shift), private.txt(e, 'reference'), litres, true) returning * into f;
  end if;
  perform private.need(litres > 0 and price > 0, 'Enter the quantity delivered and the purchase price.');
  if private.txt(e, 'method') <> 'Credit' then
    account := private.account_at(e, 'account', c);
    perform private.check_funds(account, litres * price);
  end if;
  insert into public.supplier_bills (id, organization_id, site_id, shift_id, supplier_id, fuel_delivery_id, quantity, rate, paid_from_account_id, reference, notes)
  values (c.new_id, c.org, c.site, c.shift, supplier, f.id, litres, price, account, private.txt(e, 'reference'), private.txt(e, 'notes'));
  return c.new_id;
end $$;

create function private.save_credit_sale(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare m public.meter_readings; litres numeric := private.num(e, 'qty', 3); free numeric; customer uuid; left_over numeric;
begin
  select * into m from public.meter_readings where id = private.ref(e, 'meter') and shift_id = c.shift;
  perform private.need(m.id is not null, 'Choose a meter reading from the open shift.');
  free := m.net_litres - private.credit_litres(m.id);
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

create function private.save_transaction(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare
  shown_type text := case when private.txt(e, 'expenseShift') <> '' then 'Expense' else coalesce(nullif(private.txt(e, 'type'), ''), 'Expense') end;
  kind text := replace(lower(shown_type), ' ', '_'); money numeric; account uuid; destination uuid; customer uuid; supplier uuid; owed numeric; party text := private.txt(e, 'party');
begin
  perform private.need(c.role <> 'operation_manager' or shown_type in ('Expense', 'Customer Payment', 'Customer Credit Fuel Sale'), 'Your account cannot add this type of transaction.');
  perform private.need(private.txt(e, 'expenseShift') = '' or private.ref(e, 'expenseShift') = c.shift, 'This shift is no longer open. Choose the open shift and try again.');
  perform private.check_reference(private.txt(e, 'reference'), c.org);
  if shown_type = 'Fuel Stock Receipt' then return private.save_fuel_purchase(e, c); end if;
  if shown_type = 'Customer Credit Fuel Sale' then return private.save_credit_sale(e, c); end if;
  perform private.need(kind in ('expense', 'customer_payment', 'supplier_payment', 'fuel_collection', 'transfer', 'adjustment'), 'Choose a type.');

  money := private.num(e, 'amount', 7);
  perform private.need(money > 0, 'Enter an amount greater than zero.');
  account := private.account_at(e, 'account', c);
  if kind = 'fuel_collection' then
    owed := private.fuel_revenue(c.shift) - private.fuel_collected(c.shift);
    perform private.need(money <= owed, format('Collections and credit sales cannot be more than this shift''s fuel revenue. Rs %s is left.', private.shown(greatest(0, owed))));
  elsif kind = 'customer_payment' then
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
  if kind in ('expense', 'supplier_payment', 'transfer') then perform private.check_funds(account, money); end if;
  insert into public.transactions (id, organization_id, site_id, shift_id, type, account_id, destination_account_id, customer_id, supplier_id, amount, method, description, reference, notes)
  values (c.new_id, c.org, c.site, c.shift, kind, account, destination, customer, supplier, money, coalesce(nullif(private.txt(e, 'method'), ''), 'Cash'), party, private.txt(e, 'reference'), private.txt(e, 'notes'));
  return c.new_id;
end $$;

create function private.void_entry(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare why text := private.txt(e, 'notes'); delivery uuid;
begin
  perform private.need(why <> '', 'Give a reason for voiding this transaction.');
  update public.transactions set status = 'void', void_reason = why where id = c.row_id;
  update public.fuel_credit_sales set status = 'void', void_reason = why where id = c.row_id;
  update public.supplier_bills set status = 'void', void_reason = why where id = c.row_id returning fuel_delivery_id into delivery;
  -- A delivery added together with its bill goes with it. One received on its own page stays in stock.
  update public.fuel_deliveries set status = 'void', void_reason = why where id = delivery and without_dip and status = 'posted' and shift_id = c.shift;
  return c.row_id;
end $$;

-- The one way in --------------------------------------------------------------------------------------------------------

-- Which tables a form's row can be in.
create function private.row_tables(kind text, e jsonb) returns text[] language sql immutable set search_path = '' as $$
  select case kind
    when 'Organization' then '{organizations}' when 'Site' then '{sites}' when 'User' then '{profiles}' when 'Reset password' then '{profiles}'
    when 'Product' then '{products}' when 'Price' then '{products}' when 'Customer' then '{customers}' when 'Vehicle' then '{customers}'
    when 'Account' then '{accounts}' when 'Facility' then '{facilities}' when 'Tank' then '{tanks}' when 'Delete tank' then '{tanks}' when 'DIP' then '{tanks}'
    when 'Nozzle' then '{nozzles}' when 'Reading' then '{nozzles}' when 'Close shift' then '{shifts}' when 'Reopen' then '{shifts}' when 'Sales split' then '{shifts}'
    when 'Rent payment' then '{rent_bills}' when 'Void' then '{transactions,fuel_credit_sales,supplier_bills}'
    when 'Status' then case when e ->> 'table' in ('organizations','products','tanks','nozzles','accounts','customers','facilities') then array[e ->> 'table'] when e ->> 'table' = 'users' then '{profiles}' end
  end::text[] $$;

create function private.save(kind text, e jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c private.context; t text; found_org uuid; found_site uuid; problem text; result uuid;
  for_managers constant text[] := '{Open shift,Close shift,Reading,DIP,Tank,Delete tank,Nozzle,Transaction,Receipt,Sales split,Sale,NFR,Rent payment,Profile,Password,Status}';
  for_admins constant text[] := for_managers || '{Reopen,Void,Product,Price,Customer,Vehicle,Account,Facility,Reset password}'::text[];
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
    if c.row_id is null or (c.role <> 'super_admin' and found_org is distinct from c.org) or (c.role = 'operation_manager' and found_site is distinct from private.my_site_id()) then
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

-- What the app calls. The work itself stays in the private schema, which the API cannot reach.
create function public.save(kind text, entry jsonb) returns uuid language sql set search_path = '' as $$ select private.save(kind, entry) $$;
create function public.may_manage_user(target uuid) returns boolean language sql stable set search_path = '' as $$ select private.may_manage_user(target) $$;
revoke execute on function public.save(text, jsonb), public.may_manage_user(uuid) from public, anon;
grant execute on function private.save(text, jsonb), private.may_manage_user(uuid), public.save(text, jsonb), public.may_manage_user(uuid) to authenticated;
