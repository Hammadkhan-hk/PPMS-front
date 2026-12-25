-- The price can change as a shift opens, and a site's latest shift can be deleted.
-- Deleting never removes anything. The shift and its entries get the status 'deleted', and every figure counts 'posted' entries only.

alter table public.shifts drop constraint shifts_status_check, drop constraint shifts_check,
  add constraint shifts_status_check check (status in ('open', 'closed', 'deleted')),
  add constraint shifts_check check (status = 'deleted' or (status = 'closed') = (closed_at is not null)),
  add column deleted_at timestamptz, add column deleted_by uuid references public.profiles (id), add column delete_reason text not null default '';

do $$ declare t text; begin
  foreach t in array array['fuel_credit_sales','fuel_deliveries','lubricant_deliveries','lubricant_sales','transactions','supplier_bills','rent_bills','rent_payments'] loop
    execute format('alter table public.%1$I drop constraint %1$s_status_check, add constraint %1$s_status_check check (status in (''posted'', ''void'', ''deleted''))', t);
  end loop;
end $$;

-- A manager cannot delete a shift, only ask an admin to.
create table public.shift_delete_requests (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  site_id         uuid not null,
  shift_id        uuid not null,
  reason          text not null default '',
  status          text not null default 'waiting' check (status in ('waiting', 'approved', 'declined')),
  answer          text not null default '',
  decided_at      timestamptz,
  decided_by      uuid references public.profiles (id),
  created_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id),
  foreign key (organization_id, site_id) references public.sites (organization_id, id),
  foreign key (site_id, shift_id) references public.shifts (site_id, id),
  check ((status = 'waiting') = (decided_at is null))
);
create unique index shift_delete_requests_one_waiting on public.shift_delete_requests (shift_id) where status = 'waiting';
create index shift_delete_requests_shift_idx on public.shift_delete_requests (site_id, shift_id);
create index shift_delete_requests_organization_site_idx on public.shift_delete_requests (organization_id, site_id);
create trigger a_stamp before insert on public.shift_delete_requests for each row execute function private.stamp();
create trigger z_audit after insert or update or delete on public.shift_delete_requests for each row execute function private.write_audit();

alter table public.shift_delete_requests enable row level security;
revoke all on public.shift_delete_requests from anon, authenticated;
grant select on public.shift_delete_requests to authenticated, service_role;
create policy see on public.shift_delete_requests for select to authenticated using ((select private.my_role()) = 'super_admin'
  or (organization_id = (select private.my_org_id()) and ((select private.my_role()) = 'admin' or site_id = (select private.my_site_id()))));

-- A manager may not read other people's records, but may know who changed a price or answered a request.
create function private.name_of(person uuid) returns text language sql stable security definer set search_path = '' as $$
  select p.full_name from public.profiles p where p.id = person
    and (p.role = 'super_admin' or p.organization_id = private.my_org_id() or private.my_role() = 'super_admin') and private.my_role() is not null
$$;
revoke execute on function private.name_of(uuid) from public, anon;
grant execute on function private.name_of(uuid) to authenticated, service_role;

-- Only the last shift a site opened can be deleted. When it is deleted, the one before it does not take its place, so shifts cannot be deleted one after another.
create function private.is_latest_shift(shift uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.shifts s join public.shifts later on later.site_id = s.site_id and later.opened_at > s.opened_at where s.id = shift)
$$;
revoke execute on function private.is_latest_shift(uuid) from public, anon;
grant execute on function private.is_latest_shift(uuid) to authenticated, service_role;

-- The rules, as before, with deleted shifts ---------------------------------------------------------------------------

create or replace function private.require_open_shift() returns trigger language plpgsql security definer set search_path = '' as $$
declare shift_status text;
begin
  -- Deleting a closed shift marks its entries too.
  if tg_op = 'UPDATE' and to_jsonb(new) ->> 'status' = 'deleted' then return new; end if;
  select s.status into shift_status from public.shifts s where s.id = new.shift_id for share;
  if shift_status is distinct from 'open' then
    raise exception 'This shift is closed. Reopen it first.' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and new.shift_id <> old.shift_id then
    raise exception 'An entry cannot move to another shift.' using errcode = 'P0001';
  end if;
  return new;
end $$;

create or replace function private.guard_void() returns trigger language plpgsql set search_path = '' as $$
declare
  -- Worked-out columns are still empty in a before trigger, so they are left out of the comparison.
  void_columns text[] := array['status', 'void_reason', 'voided_at', 'voided_by']
    || (select coalesce(array_agg(a.attname::text), '{}') from pg_catalog.pg_attribute a where a.attrelid = tg_relid and a.attgenerated <> '');
begin
  if old.status = 'void' then raise exception 'This entry is already voided.' using errcode = 'P0001'; end if;
  if to_jsonb(new) - void_columns is distinct from to_jsonb(old) - void_columns or new.status not in ('void', 'deleted') then
    raise exception 'Posted entries cannot be edited. Void this one and add a new entry.' using errcode = 'P0001';
  end if;
  -- The reason for a deleted shift is on the shift.
  if new.status = 'deleted' then return new; end if;
  if coalesce(btrim(new.void_reason), '') = '' then
    raise exception 'Give a reason for voiding this entry.' using errcode = 'P0001';
  end if;
  new.voided_at := now();
  new.voided_by := coalesce((select auth.uid()), new.voided_by);
  return new;
end $$;

create or replace function private.guard_shift() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  signed_in boolean := (select auth.uid()) is not null;
  last_date date;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'open' then raise exception 'A new shift starts open.' using errcode = 'P0001'; end if;
    if new.business_date > (now() at time zone 'Asia/Karachi')::date then
      raise exception 'The shift date cannot be in the future.' using errcode = 'P0001';
    end if;
    select max(s.business_date) into last_date from public.shifts s where s.site_id = new.site_id and s.status <> 'deleted';
    if new.business_date < last_date then
      raise exception 'The last shift was for %. Use that date or a later one.', last_date using errcode = 'P0001';
    end if;
    return new;
  end if;

  if new.site_id <> old.site_id or new.business_date <> old.business_date then
    raise exception 'A shift keeps its site and date.' using errcode = 'P0001';
  end if;
  if old.status = 'deleted' then
    raise exception 'This shift was deleted.' using errcode = 'P0001';
  end if;
  if new.status = 'deleted' then
    if signed_in and private.my_role() not in ('super_admin', 'admin') then
      raise exception 'Only an admin can delete a shift.' using errcode = '42501';
    end if;
    if not private.is_latest_shift(old.id) then
      raise exception 'Only the latest shift at a site can be deleted.' using errcode = 'P0001';
    end if;
    new.deleted_at := now(); new.deleted_by := (select auth.uid());
    return new;
  end if;
  if old.status = 'closed' and new.status = 'closed' then
    raise exception 'This shift is closed. Reopen it first.' using errcode = 'P0001';
  end if;
  if old.status = 'open' and new.status = 'closed' then
    new.closed_at := case when signed_in then now() else coalesce(new.closed_at, now()) end;
    new.closed_by := coalesce((select auth.uid()), new.closed_by);
  elsif old.status = 'closed' and new.status = 'open' then
    if signed_in and private.my_role() not in ('super_admin', 'admin') then
      raise exception 'Only an admin can reopen a shift.' using errcode = '42501';
    end if;
    if coalesce(btrim(new.reopen_reason), '') = '' then
      raise exception 'Give a reason for reopening this shift.' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.shifts s where s.site_id = old.site_id and s.id <> old.id and s.status <> 'deleted'
               and (s.business_date, s.opened_at) > (old.business_date, old.opened_at)) then
      raise exception 'Only the latest shift can be reopened.' using errcode = 'P0001';
    end if;
    new.closed_at := null; new.closed_by := null;
    new.reopened_at := now(); new.reopened_by := (select auth.uid());
  end if;
  return new;
end $$;

create or replace function private.write_audit() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  before jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  after  jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  entry  jsonb := coalesce(after, before);
  actor  uuid  := (select auth.uid());
begin
  -- A deleted shift is one line in the history. Its entries are still in their tables.
  if tg_op = 'UPDATE' and tg_table_name <> 'shifts' and after ->> 'status' = 'deleted' then return null; end if;
  insert into public.audit_log (organization_id, site_id, actor_id, actor_name, action, table_name, record_id, reason, old_values, new_values)
  values (
    case tg_table_name when 'organizations' then (entry ->> 'id')::uuid else (entry ->> 'organization_id')::uuid end,
    case tg_table_name when 'sites' then (entry ->> 'id')::uuid else (entry ->> 'site_id')::uuid end,
    actor, coalesce((select p.full_name from public.profiles p where p.id = actor), 'PPMS'),
    lower(tg_op), tg_table_name, (entry ->> 'id')::uuid,
    nullif(coalesce(case when after ->> 'status' is distinct from before ->> 'status'
      then coalesce(case when after ->> 'status' = 'deleted' then after ->> 'delete_reason' end, after ->> 'void_reason', after ->> 'reopen_reason', nullif(after ->> 'answer', '')) end, after ->> 'reason'), ''),
    before, after);
  return null;
end $$;

create or replace function private.guard_equipment() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'tanks' then
    if new.status = 'inactive' and exists (select 1 from public.nozzles n where n.tank_id = new.id and n.status = 'active') then
      raise exception 'Turn off the nozzles on this tank first.' using errcode = 'P0001';
    end if;
    if tg_op = 'UPDATE' and new.opening_litres <> old.opening_litres
       and private.tank_used(new.id) then
      raise exception 'The opening stock is fixed once this tank has records.' using errcode = 'P0001';
    end if;
  else
    if new.status = 'active' and not exists (select 1 from public.tanks t where t.id = new.tank_id and t.status = 'active') then
      raise exception 'Turn on the tank for this nozzle first.' using errcode = 'P0001';
    end if;
    if tg_op = 'UPDATE' and new.opening_meter <> old.opening_meter
       and exists (select 1 from public.meter_readings r join public.shifts s on s.id = r.shift_id where r.nozzle_id = new.id and s.status <> 'deleted') then
      raise exception 'The opening meter is fixed once this nozzle has readings.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

create or replace function private.meter_before(nozzle uuid, shift uuid) returns numeric language sql stable set search_path = '' as $$
  select coalesce((select r.closing_meter from public.meter_readings r join public.shifts s on s.id = r.shift_id
                   where r.nozzle_id = nozzle and s.id is distinct from shift and s.status <> 'deleted'
                   order by s.business_date desc, s.opened_at desc, r.segment_no desc limit 1),
                  (select n.opening_meter from public.nozzles n where n.id = nozzle)) $$;

create or replace function private.tank_before(tank uuid, shift uuid) returns numeric language sql stable set search_path = '' as $$
  select coalesce((select d.dip_litres from public.shift_tank_dips d join public.shifts s on s.id = d.shift_id
                   where d.tank_id = tank and d.dip_litres is not null and s.id is distinct from shift and s.status <> 'deleted'
                   order by s.business_date desc, s.opened_at desc limit 1),
                  (select t.opening_litres from public.tanks t where t.id = tank)) $$;

create or replace function private.save_nozzle(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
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
  used := exists (select 1 from public.meter_readings r join public.shifts s on s.id = r.shift_id where r.nozzle_id = n.id and s.status <> 'deleted');
  perform private.need(t.id = n.tank_id or not exists (select 1 from public.meter_readings r where r.nozzle_id = n.id and r.shift_id = c.shift),
    'Close the current shift before moving this nozzle to another tank.');
  update public.nozzles set name = private.txt(e, 'name'), tank_id = t.id, product_id = t.product_id,
    opening_meter = case when used then n.opening_meter else private.num(e, 'opening', 3) end where id = n.id;
  return n.id;
end $$;

create or replace view public.tank_reconciliation with (security_invoker = true) as
select d.organization_id, d.site_id, d.shift_id, d.tank_id, d.opening_litres, r.received_litres, s.sold_litres,
  d.opening_litres + r.received_litres - s.sold_litres as expected_litres,
  d.dip_litres,
  d.dip_litres - (d.opening_litres + r.received_litres - s.sold_litres) as variance_litres
from public.shift_tank_dips d
cross join lateral (select coalesce(sum(f.received_litres), 0) as received_litres from public.fuel_deliveries f
  where f.shift_id = d.shift_id and f.tank_id = d.tank_id and f.status = 'posted') r
cross join lateral (select coalesce(sum(m.net_litres), 0) as sold_litres from public.meter_readings m
  where m.shift_id = d.shift_id and m.tank_id = d.tank_id) s
where not exists (select 1 from public.shifts h where h.id = d.shift_id and h.status = 'deleted');

-- Saving ----------------------------------------------------------------------------------------------------------------

-- As before, with new prices. The form sends price_<product id> only when the person says a price changed.

create or replace function private.open_shift(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare d date := private.day(e, 'businessDate'); k text; fuel uuid; new_price numeric; last_day date;
begin
  perform private.need(c.shift is null, 'This site already has an open shift.');
  perform private.need(c.site is not null, 'Choose a site.');
  perform private.need(d is not null, 'Enter the shift date.');
  -- A manager opens the days in order, so a missed day cannot be skipped. Once today has a shift, another one today is allowed. An admin may skip days, for example after a closure.
  if c.role = 'operation_manager' then
    select max(business_date) into last_day from public.shifts where site_id = c.site and status <> 'deleted';
    perform private.need(last_day is null or d = least(last_day + 1, (now() at time zone 'Asia/Karachi')::date),
      format('The last shift was for %s, so the next one to open is %s.', to_char(last_day, 'DD/MM/YYYY'), to_char(least(last_day + 1, (now() at time zone 'Asia/Karachi')::date), 'DD/MM/YYYY')));
  end if;
  insert into public.shifts (id, organization_id, site_id, business_date, operator_name) values (c.new_id, c.org, c.site, d, coalesce(
    (select full_name from public.profiles where id = c.user_id and role = 'operation_manager'),
    (select full_name from public.profiles where site_id = c.site and role = 'operation_manager' and status = 'active' order by created_at limit 1),
    (select full_name from public.profiles where id = c.user_id)));
  -- Stock carries on from the last measured dip. Meters carry on from their last reading.
  insert into public.shift_tank_dips (organization_id, site_id, shift_id, tank_id, opening_litres)
  select t.organization_id, t.site_id, c.new_id, t.id, private.tank_before(t.id, c.new_id) from public.tanks t where t.site_id = c.site;
  -- For this site only. A price typed again unchanged is not a change. Nothing is sold yet, so no reading has to be split.
  for k in select x from jsonb_object_keys(e) x where x like 'price\_%' order by x loop
    select id into fuel from public.products where id = private.ref(jsonb_build_object('id', substr(k, 7)), 'id') and organization_id = c.org and category = 'fuel' and status = 'active';
    perform private.need(fuel is not null, 'Choose a product.');
    new_price := private.num(e, k, 4);
    perform private.need(new_price > 0, 'Enter a price greater than zero.');
    if new_price <> private.price_at(fuel, c.site) then
      insert into public.product_prices (organization_id, site_id, product_id, price, reason) values (c.org, c.site, fuel, new_price, 'Shift opened for ' || to_char(d, 'DD/MM/YYYY'));
    end if;
  end loop;
  return c.new_id;
end $$;

-- As before, but a delivery takes the day of the open shift. When it was typed in is in created_at.
create or replace function private.save_receipt(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare
  p public.products; t public.tanks; supplier text := private.txt(e, 'party'); received date := private.day(e, 'date'); shift_day date := (select business_date from public.shifts where id = c.shift);
  product_qty numeric; required numeric; actual numeric; litres numeric;
begin
  select * into p from public.products where id = private.ref(e, 'product') and organization_id = c.org and status = 'active';
  perform private.need(p.id is not null, 'Choose an active product for this receipt.');
  perform private.need(received is not null, 'Enter the receiving date.');
  perform private.need(received <= (now() at time zone 'Asia/Karachi')::date, 'The receiving date cannot be in the future.');
  perform private.need(received = shift_day, format('The open shift is for %s, so this delivery goes into that day. Use that date.', to_char(shift_day, 'DD/MM/YYYY')));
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

create function private.delete_shift(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare t text; short text;
begin
  -- First, so its rules are checked before anything is marked.
  update public.shifts set status = 'deleted', delete_reason = private.txt(e, 'notes') where id = c.row_id;
  foreach t in array array['fuel_credit_sales','supplier_bills','rent_payments','rent_bills','transactions','lubricant_sales','lubricant_deliveries','fuel_deliveries'] loop
    execute format('update public.%I set status = ''deleted'' where shift_id = $1 and status = ''posted'' ', t) using c.row_id;
  end loop;
  -- Money and fuel go back to what they were before the shift. Packs can also be corrected by hand, outside a shift.
  select p.name into short from public.lubricant_stock l join public.products p on p.id = l.product_id where l.site_id = c.site and l.packs < 0 limit 1;
  perform private.need(short is null, format('%s would have less than zero packs left, because its stock was corrected after this shift received it. Correct its stock first.', short));
  update public.shift_delete_requests set status = 'approved', answer = private.txt(e, 'notes'), decided_at = now(), decided_by = c.user_id where shift_id = c.row_id and status = 'waiting';
  return c.row_id;
end $$;

create function private.ask_delete_shift(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare s public.shifts;
begin
  perform private.need(c.role = 'operation_manager', 'You can delete this shift yourself.');
  select * into s from public.shifts where id = c.row_id;
  perform private.need(s.status <> 'deleted', 'This shift was deleted.');
  perform private.need(private.is_latest_shift(s.id),
    'Only the latest shift at a site can be deleted.');
  perform private.need(not exists (select 1 from public.shift_delete_requests r where r.shift_id = s.id and r.status = 'waiting'), 'You already asked for this. Your admin has not answered yet.');
  insert into public.shift_delete_requests (id, organization_id, site_id, shift_id, reason) values (c.new_id, c.org, c.site, s.id, private.txt(e, 'notes'));
  return c.new_id;
end $$;

create function private.decline_deletion(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
begin
  update public.shift_delete_requests set status = 'declined', answer = private.txt(e, 'notes'), decided_at = now(), decided_by = c.user_id where id = c.row_id and status = 'waiting';
  perform private.need(found, 'This request was already answered.');
  return c.row_id;
end $$;

revoke execute on function private.delete_shift(jsonb, private.context), private.ask_delete_shift(jsonb, private.context), private.decline_deletion(jsonb, private.context) from public, anon, authenticated;

create or replace function private.row_tables(kind text, e jsonb) returns text[] language sql immutable set search_path = '' as $$
  select case kind
    when 'Organization' then '{organizations}' when 'Site' then '{sites}' when 'User' then '{profiles}' when 'Reset password' then '{profiles}'
    when 'Product' then '{products}' when 'Price' then '{products}' when 'Customer' then '{customers}' when 'Vehicle' then '{customers}'
    when 'Account' then '{accounts}' when 'Facility' then '{facilities}' when 'Tank' then '{tanks}' when 'Delete tank' then '{tanks}' when 'DIP' then '{tanks}'
    when 'Nozzle' then '{nozzles}' when 'Reading' then '{nozzles}' when 'Close shift' then '{shifts}' when 'Reopen' then '{shifts}' when 'Sales split' then '{shifts}'
    when 'Delete shift' then '{shifts}' when 'Ask to delete shift' then '{shifts}' when 'Decline deletion' then '{shift_delete_requests}'
    when 'Rent payment' then '{rent_bills}' when 'Void' then '{transactions,fuel_credit_sales,supplier_bills}'
    when 'Status' then case when e ->> 'table' in ('organizations','products','tanks','nozzles','accounts','customers','facilities') then array[e ->> 'table'] when e ->> 'table' = 'users' then '{profiles}' end
  end::text[] $$;

-- Every reading typed on one sheet, saved together: when one is refused, none is saved.
create function private.save_readings(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare entry jsonb; nozzle public.nozzles; one private.context := c;
begin
  perform private.need(jsonb_typeof(e -> 'readings') = 'array' and jsonb_array_length(e -> 'readings') between 1 and 200, 'Enter at least one reading.');
  perform private.need(private.ref(e, 'shift') = c.shift, 'The shift these readings are for is no longer open. Close this screen and check the open shift.');
  for entry in select x from jsonb_array_elements(e -> 'readings') x loop
    select * into nozzle from public.nozzles where id = private.ref(entry, 'row') and site_id = c.site;
    if nozzle.id is null then raise exception 'This record was not found at your site or organization.' using errcode = '42501'; end if;
    one.row_id := nozzle.id; one.new_id := gen_random_uuid();
    begin
      perform private.save_reading(entry, one);
    exception when raise_exception then perform private.fail(nozzle.name || ': ' || sqlerrm);
    end;
  end loop;
  return c.shift;
end $$;
revoke execute on function private.save_readings(jsonb, private.context) from public, anon, authenticated;

create or replace function private.save(kind text, e jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c private.context; t text; found_org uuid; found_site uuid; problem text; result uuid;
  for_managers constant text[] := '{Open shift,Close shift,Reading,Readings,DIP,Tank,Delete tank,Nozzle,Transaction,Receipt,Sales split,Sale,NFR,Rent payment,Profile,Password,Status,Price,Ask to delete shift}';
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

  if kind = any ('{Tank,Nozzle,Customer,Account,Facility}'::text[]) and c.site is null then perform private.fail('Choose a site.'); end if;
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

-- As before, with when each entry was really typed in and last changed, whatever day its shift is for. Without deleted shifts and their entries. Only the Super Admin still gets those. Also who changed each price, and the requests to delete a shift.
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
    'transactions', (select coalesce(jsonb_agg(x.entry || jsonb_build_object('date', h.business_date, 'site', s.name) order by x.created_at desc), '[]') from (
        select t.shift_id, t.created_at, jsonb_strip_nulls(jsonb_build_object('id', t.id, 'organizationId', t.organization_id, 'shift', t.shift_id, 'type', initcap(replace(t.type, '_', ' ')), 'status', initcap(t.status),
          'reference', t.reference, 'party', t.description, 'notes', t.notes, 'amount', t.amount, 'method', t.method, 'account', t.account_id, 'destination', t.destination_account_id, 'customer', t.customer_id, 'voidReason', t.void_reason, 'createdAt', t.created_at, 'updatedAt', t.voided_at)) as entry
        from public.transactions t where t.organization_id = org
        union all
        select f.shift_id, f.created_at, jsonb_strip_nulls(jsonb_build_object('id', f.id, 'organizationId', f.organization_id, 'shift', f.shift_id, 'type', 'Customer Credit Fuel Sale', 'status', initcap(f.status),
          'reference', f.reference, 'party', c.name, 'notes', f.notes, 'amount', f.amount, 'method', 'Credit', 'customer', f.customer_id, 'vehicle', f.vehicle_id, 'meter', f.meter_reading_id, 'qty', f.litres, 'rate', f.rate, 'voidReason', f.void_reason, 'createdAt', f.created_at, 'updatedAt', f.voided_at))
        from public.fuel_credit_sales f join public.customers c on c.id = f.customer_id where f.organization_id = org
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
