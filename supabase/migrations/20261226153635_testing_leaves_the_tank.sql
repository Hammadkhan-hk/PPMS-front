-- Testing litres never go back into the tank. They are still not a sale, but they now leave the tank's stock.
-- Nothing stored changes: expected stock and gain or loss are worked out each time.

create or replace function private.tank_expected(tank uuid, shift uuid) returns numeric language sql stable set search_path = '' as $$
  select coalesce((select d.opening_litres from public.shift_tank_dips d where d.tank_id = tank and d.shift_id = shift), private.tank_before(tank, shift))
    + coalesce((select sum(f.received_litres) from public.fuel_deliveries f where f.tank_id = tank and f.shift_id = shift and f.status = 'posted'), 0)
    - coalesce((select sum(r.closing_meter - r.opening_meter) from public.meter_readings r where r.tank_id = tank and r.shift_id = shift), 0) $$;

create or replace view public.tank_reconciliation with (security_invoker = true) as
select d.organization_id, d.site_id, d.shift_id, d.tank_id, d.opening_litres, r.received_litres, s.sold_litres,
  d.opening_litres + r.received_litres - s.sold_litres as expected_litres,
  d.dip_litres,
  d.dip_litres - (d.opening_litres + r.received_litres - s.sold_litres) as variance_litres
from public.shift_tank_dips d
cross join lateral (select coalesce(sum(f.received_litres), 0) as received_litres from public.fuel_deliveries f
  where f.shift_id = d.shift_id and f.tank_id = d.tank_id and f.status = 'posted') r
-- Everything pumped out of the tank, testing included.
cross join lateral (select coalesce(sum(m.closing_meter - m.opening_meter), 0) as sold_litres from public.meter_readings m
  where m.shift_id = d.shift_id and m.tank_id = d.tank_id) s
where not exists (select 1 from public.shifts h where h.id = d.shift_id and h.status = 'deleted');

-- As before, with testing counted in what the tank must hold.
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
  available := private.tank_expected(t.id, c.shift) + coalesce(last.closing_meter - last.opening_meter, 0);
  perform private.need(closing - opening <= available, format('This is more than the %s L left in %s. Check the reading, or record the delivery first.', private.shown(available), t.name));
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
