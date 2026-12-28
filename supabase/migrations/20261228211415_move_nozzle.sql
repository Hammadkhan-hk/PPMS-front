-- A nozzle set up on the wrong tank can be moved during a shift by an admin or the Super Admin. Its readings of the open shift
-- move with it: the litres come out of the right tank, and are sold as that tank's fuel at its price. Closed shifts stay as they are.
create or replace function private.save_nozzle(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare n public.nozzles; t public.tanks; used boolean; pumped numeric; available numeric; other_fuel boolean;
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
  -- Empty when nothing is recorded for this nozzle in the open shift.
  select sum(r.closing_meter - r.opening_meter) into pumped from public.meter_readings r where r.nozzle_id = n.id and r.shift_id = c.shift;
  if t.id <> n.tank_id and pumped is not null then
    perform private.need(c.role <> 'operation_manager', 'Close the current shift before moving this nozzle to another tank, or ask an admin to move it now.');
    other_fuel := t.product_id <> n.product_id;
    if other_fuel then
      perform private.need(not exists (select 1 from public.meter_readings r where r.nozzle_id = n.id and r.shift_id = c.shift and private.credit_litres(r.id) > 0),
        'Fuel from this nozzle is already sold on credit in this shift. Void those credit sales first, then move the nozzle.');
      -- Which litres were sold before the other fuel's price changed is not known.
      perform private.need(not exists (select 1 from public.meter_readings r where r.shift_id = c.shift and r.product_id = t.product_id and r.segment_no > 1),
        'The price of the fuel in that tank changed during this shift. Close the shift before moving this nozzle there.');
    end if;
    available := private.tank_expected(t.id, c.shift);
    perform private.need(pumped <= available, format('This nozzle pumped more than the %s L left in %s. Check the reading, or record the delivery first.', private.shown(available), t.name));
    update public.meter_readings set tank_id = t.id, product_id = t.product_id, rate = case when other_fuel then private.price_at(t.product_id, c.site) else rate end
      where nozzle_id = n.id and shift_id = c.shift;
    perform private.need(private.fuel_collected(c.shift) <= private.fuel_revenue(c.shift), 'More money is already recorded from this shift''s fuel than it would come to after this move. Void a collection first.');
    perform private.check_split(c.shift);
  end if;
  update public.nozzles set name = private.txt(e, 'name'), tank_id = t.id, product_id = t.product_id,
    opening_meter = case when used then n.opening_meter else private.num(e, 'opening', 3) end where id = n.id;
  return n.id;
end $$;
