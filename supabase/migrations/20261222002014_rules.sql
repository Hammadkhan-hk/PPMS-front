-- Rules the database keeps by itself, whichever screen or script does the writing.

-- Who is asking. All three are empty for a signed-out, inactive or unknown user, or one in an inactive organization.
create function private.my_role() returns text language sql stable security definer set search_path = '' as $$
  select p.role from public.profiles p left join public.organizations o on o.id = p.organization_id
  where p.id = (select auth.uid()) and p.status = 'active' and (p.role = 'super_admin' or o.status = 'active')
$$;
create function private.my_org_id() returns uuid language sql stable security definer set search_path = '' as $$
  select p.organization_id from public.profiles p where p.id = (select auth.uid()) and private.my_role() is not null
$$;
create function private.my_site_id() returns uuid language sql stable security definer set search_path = '' as $$
  select p.site_id from public.profiles p where p.id = (select auth.uid()) and private.my_role() is not null
$$;
revoke execute on function private.my_role(), private.my_org_id(), private.my_site_id() from public, anon;
grant execute on function private.my_role(), private.my_org_id(), private.my_site_id() to authenticated, service_role;

-- Fills in who and when. A signed-in person can never put someone else's name on a record.
create function private.stamp() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce((select auth.uid()), new.created_by);
    if (select auth.uid()) is not null then new.created_at := now(); end if;
  end if;
  return new;
end $$;
create function private.touch() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

-- Entries go into an open shift only. Locks the shift row so it cannot close halfway through a save.
create function private.require_open_shift() returns trigger language plpgsql security definer set search_path = '' as $$
declare shift_status text;
begin
  select s.status into shift_status from public.shifts s where s.id = new.shift_id for share;
  if shift_status is distinct from 'open' then
    raise exception 'This shift is closed. Reopen it first.' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and new.shift_id <> old.shift_id then
    raise exception 'An entry cannot move to another shift.' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- A posted entry never changes. It can only be voided, once, with a reason.
create function private.guard_void() returns trigger language plpgsql set search_path = '' as $$
declare
  -- Worked-out columns are still empty in a before trigger, so they are left out of the comparison.
  void_columns text[] := array['status', 'void_reason', 'voided_at', 'voided_by']
    || (select coalesce(array_agg(a.attname::text), '{}') from pg_catalog.pg_attribute a where a.attrelid = tg_relid and a.attgenerated <> '');
begin
  if old.status = 'void' then raise exception 'This entry is already voided.' using errcode = 'P0001'; end if;
  if to_jsonb(new) - void_columns is distinct from to_jsonb(old) - void_columns or new.status <> 'void' then
    raise exception 'Posted entries cannot be edited. Void this one and add a new entry.' using errcode = 'P0001';
  end if;
  if coalesce(btrim(new.void_reason), '') = '' then
    raise exception 'Give a reason for voiding this entry.' using errcode = 'P0001';
  end if;
  new.voided_at := now();
  new.voided_by := coalesce((select auth.uid()), new.voided_by);
  return new;
end $$;

create function private.guard_shift() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  signed_in boolean := (select auth.uid()) is not null;
  last_date date;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'open' then raise exception 'A new shift starts open.' using errcode = 'P0001'; end if;
    if new.business_date > (now() at time zone 'Asia/Karachi')::date then
      raise exception 'The shift date cannot be in the future.' using errcode = 'P0001';
    end if;
    select max(s.business_date) into last_date from public.shifts s where s.site_id = new.site_id;
    if new.business_date < last_date then
      raise exception 'The last shift was for %. Use that date or a later one.', last_date using errcode = 'P0001';
    end if;
    return new;
  end if;

  if new.site_id <> old.site_id or new.business_date <> old.business_date then
    raise exception 'A shift keeps its site and date.' using errcode = 'P0001';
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
    if exists (select 1 from public.shifts s where s.site_id = old.site_id and s.id <> old.id
               and (s.business_date, s.opened_at) > (old.business_date, old.opened_at)) then
      raise exception 'Only the latest shift can be reopened.' using errcode = 'P0001';
    end if;
    new.closed_at := null; new.closed_by := null;
    new.reopened_at := now(); new.reopened_by := (select auth.uid());
  end if;
  return new;
end $$;

-- Role, organization and email never change from the app. Admins may only switch a manager on or off.
create function private.guard_profile() returns trigger language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); my_role text := private.my_role();
begin
  if me is null then return new; end if;
  if new.id <> old.id or new.role <> old.role or new.organization_id is distinct from old.organization_id then
    raise exception 'A role or organization cannot be changed.' using errcode = '42501';
  end if;
  if new.email <> old.email then
    raise exception 'Change the sign-in email through the account settings.' using errcode = '42501';
  end if;
  if old.id = me then
    if new.status <> old.status or new.site_id is distinct from old.site_id then
      raise exception 'You cannot change your own access.' using errcode = '42501';
    end if;
  elsif my_role = 'admin' then
    if new.full_name <> old.full_name or new.phone <> old.phone or new.site_id is distinct from old.site_id then
      raise exception 'Only the Super Admin can change these details.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

-- Keeps the copy of the email in step when Supabase Auth confirms a new one.
create function private.sync_email() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = new.email where id = new.id and email <> new.email;
  return new;
end $$;

-- Fuel goes in tanks, lubricants are sold in packs.
create function private.require_category() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.products p where p.id = new.product_id and p.category = tg_argv[0]) then
    raise exception 'Choose a % product.', tg_argv[0] using errcode = 'P0001';
  end if;
  return new;
end $$;

-- products.price follows the price list.
create function private.first_price() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.product_prices (organization_id, product_id, price, reason, created_by)
  values (new.organization_id, new.id, new.price, 'First price', new.created_by);
  return new;
end $$;
create function private.apply_price() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_when = 'BEFORE' then
    select case when exists (select 1 from public.product_prices h where h.product_id = p.id) then p.price end
      into new.previous_price from public.products p where p.id = new.product_id for update;
    return new;
  end if;
  update public.products set price = new.price where id = new.product_id and price <> new.price;
  return new;
end $$;

-- True once a nozzle, reading, delivery or measured dip points at the tank.
create function private.tank_used(tank uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.nozzles n where n.tank_id = tank)
      or exists (select 1 from public.meter_readings r where r.tank_id = tank)
      or exists (select 1 from public.fuel_deliveries f where f.tank_id = tank)
      or exists (select 1 from public.shift_tank_dips d join public.shifts s on s.id = d.shift_id
                 where d.tank_id = tank and (d.dip_litres is not null or s.status = 'closed'))
$$;

create function private.guard_equipment() returns trigger language plpgsql security definer set search_path = '' as $$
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
       and exists (select 1 from public.meter_readings r where r.nozzle_id = new.id) then
      raise exception 'The opening meter is fixed once this nozzle has readings.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

create function private.write_audit() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  before jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  after  jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  entry  jsonb := coalesce(after, before);
  actor  uuid  := (select auth.uid());
begin
  insert into public.audit_log (organization_id, site_id, actor_id, actor_name, action, table_name, record_id, reason, old_values, new_values)
  values (
    case tg_table_name when 'organizations' then (entry ->> 'id')::uuid else (entry ->> 'organization_id')::uuid end,
    case tg_table_name when 'sites' then (entry ->> 'id')::uuid else (entry ->> 'site_id')::uuid end,
    actor, coalesce((select p.full_name from public.profiles p where p.id = actor), 'PPMS'),
    lower(tg_op), tg_table_name, (entry ->> 'id')::uuid,
    nullif(coalesce(case when after ->> 'status' is distinct from before ->> 'status'
      then coalesce(after ->> 'void_reason', after ->> 'reopen_reason') end, after ->> 'reason'), ''),
    before, after);
  return null;
end $$;

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.my_role(), private.my_org_id(), private.my_site_id() to authenticated, service_role;

do $$
declare t text;
begin
  foreach t in array array['organizations','sites','profiles','products','product_prices','tanks','nozzles','shifts','shift_tank_dips',
    'meter_readings','shift_sales_splits','accounts','customers','customer_vehicles','fuel_credit_sales','suppliers','fuel_deliveries',
    'lubricant_deliveries','lubricant_sales','lubricant_adjustments','transactions','supplier_bills','facilities','rent_bills','rent_payments'] loop
    execute format('create trigger a_stamp before insert on public.%I for each row execute function private.stamp()', t);
    execute format('create trigger z_audit after insert or update or delete on public.%I for each row execute function private.write_audit()', t);
  end loop;
  foreach t in array array['organizations','sites','profiles','products','tanks','nozzles','shifts','shift_tank_dips','meter_readings',
    'shift_sales_splits','accounts','customers','customer_vehicles','suppliers','facilities'] loop
    execute format('create trigger z_touch before update on public.%I for each row execute function private.touch()', t);
  end loop;
  foreach t in array array['shift_tank_dips','meter_readings','shift_sales_splits','fuel_credit_sales','fuel_deliveries','lubricant_deliveries',
    'lubricant_sales','transactions','supplier_bills','rent_bills','rent_payments'] loop
    execute format('create trigger b_open_shift before insert or update on public.%I for each row execute function private.require_open_shift()', t);
  end loop;
  foreach t in array array['fuel_credit_sales','fuel_deliveries','lubricant_deliveries','lubricant_sales','transactions','supplier_bills','rent_bills','rent_payments'] loop
    execute format('create trigger c_guard_void before update on public.%I for each row execute function private.guard_void()', t);
  end loop;
end $$;

create trigger b_guard before insert or update on public.shifts for each row execute function private.guard_shift();
create trigger b_guard before update on public.profiles for each row execute function private.guard_profile();
create trigger b_guard before insert or update on public.tanks for each row execute function private.guard_equipment();
create trigger b_guard before insert or update on public.nozzles for each row execute function private.guard_equipment();
create trigger c_category before insert or update of product_id on public.tanks for each row execute function private.require_category('fuel');
create trigger c_category before insert on public.shift_sales_splits for each row execute function private.require_category('fuel');
create trigger c_category before insert on public.lubricant_deliveries for each row execute function private.require_category('lubricant');
create trigger c_category before insert on public.lubricant_sales for each row execute function private.require_category('lubricant');
create trigger c_category before insert on public.lubricant_adjustments for each row execute function private.require_category('lubricant');
create trigger y_first_price after insert on public.products for each row execute function private.first_price();
create trigger c_previous_price before insert on public.product_prices for each row execute function private.apply_price();
create trigger y_apply_price after insert on public.product_prices for each row execute function private.apply_price();
create trigger ppms_sync_email after update of email on auth.users for each row execute function private.sync_email();
