-- Closes gaps found in the review of 2026-12-22.

-- A sign-in token stays valid for up to an hour. It now stops working the moment its session is ended,
-- for example when an administrator sets a new password.
create or replace function private.my_role() returns text language sql stable security definer set search_path = '' as $$
  select p.role from public.profiles p left join public.organizations o on o.id = p.organization_id
  cross join (select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id', '')::uuid as id) here
  where p.id = (select auth.uid()) and p.status = 'active' and (p.role = 'super_admin' or o.status = 'active')
    and (here.id is null or exists (select 1 from auth.sessions s where s.id = here.id and s.user_id = p.id))
$$;

-- Supabase's own helper, which nobody needs to call.
do $$ begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;

-- A void follows the same limits as a new entry: no account, tank or amount owed may end up below zero.
create or replace function private.void_entry(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare why text := private.txt(e, 'notes'); t public.transactions; f public.fuel_credit_sales; b public.supplier_bills; d public.fuel_deliveries; bad text;
begin
  perform private.need(why <> '', 'Give a reason for voiding this transaction.');
  update public.transactions set status = 'void', void_reason = why where id = c.row_id returning * into t;
  update public.fuel_credit_sales set status = 'void', void_reason = why where id = c.row_id returning * into f;
  update public.supplier_bills set status = 'void', void_reason = why where id = c.row_id returning * into b;
  -- A delivery added together with its bill goes with it. One received on its own page stays in stock.
  update public.fuel_deliveries set status = 'void', void_reason = why where id = b.fuel_delivery_id and without_dip and status = 'posted' and shift_id = c.shift returning * into d;

  select a.name into bad from public.account_balances a where a.balance < 0
    and a.account_id = case when t.type in ('customer_payment', 'fuel_collection', 'adjustment') then t.account_id when t.type = 'transfer' then t.destination_account_id end;
  perform private.need(bad is null, format('This money is already spent. %s would be left with less than zero. Void what was paid from it first.', bad));
  select x.name into bad from public.customer_balances x where x.customer_id = f.customer_id and x.owed < 0;
  perform private.need(bad is null, format('%s has already paid for this. Void the payment first.', bad));
  if b.id is not null and b.paid_from_account_id is null and (select coalesce(sum(x.owed), 0) from public.supplier_balances x where x.supplier_id = b.supplier_id) < 0 then
    perform private.fail(format('%s has already been paid for this. Void the payment first.', (select x.name from public.suppliers x where x.id = b.supplier_id)));
  end if;
  if d.id is not null and private.tank_expected(d.tank_id, c.shift) < 0 then
    perform private.fail(format('Some of this fuel is already sold. The readings show more fuel than %s would have left.', (select x.name from public.tanks x where x.id = d.tank_id)));
  end if;
  return c.row_id;
end $$;

-- A correction sent twice counts once.
create or replace function private.save_product(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare
  p public.products; packs numeric; kind text := private.txt(e, 'type'); stock_id uuid := md5(c.new_id || 'stock')::uuid;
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
      -- The id comes from the form's own, so a correction sent again after a dropped connection is not added twice.
      insert into public.lubricant_adjustments (id, organization_id, site_id, product_id, packs, kind, reason)
      values (stock_id, c.org, c.site, p.id, packs, case when c.row_id is null then 'opening' else 'correction' end,
        coalesce(nullif(private.txt(e, 'notes'), ''), case when c.row_id is null then 'Opening stock' else 'Stock corrected' end)) on conflict (id) do nothing;
      perform private.need(packs = (select a.packs from public.lubricant_adjustments a where a.id = stock_id), 'The stock was already changed from this form. Close it and open it again.');
      perform private.need(coalesce((select l.packs from public.lubricant_stock l where l.site_id = c.site and l.product_id = p.id), 0) >= 0, 'This would take the stock below zero.');
    end if;
  end if;
  return p.id;
end $$;

-- Stock cannot arrive on a day that has not come yet.
create or replace function private.save_receipt(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare
  p public.products; t public.tanks; supplier text := private.txt(e, 'party'); received date := private.day(e, 'date');
  product_qty numeric; required numeric; actual numeric; litres numeric;
begin
  select * into p from public.products where id = private.ref(e, 'product') and organization_id = c.org and status = 'active';
  perform private.need(p.id is not null, 'Choose an active product for this receipt.');
  perform private.need(received is not null, 'Enter the receiving date.');
  perform private.need(received <= (now() at time zone 'Asia/Karachi')::date, 'The receiving date cannot be in the future.');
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

-- Finds the supplier by name, or adds it.
create or replace function private.supplier_named(supplier text, org uuid) returns uuid language plpgsql set search_path = '' as $$
declare v uuid;
begin
  perform private.need(supplier <> '', 'Enter the supplier.');
  select id into v from public.suppliers where organization_id = org and lower(name) = lower(supplier);
  if v is null then insert into public.suppliers (organization_id, name) values (org, supplier) on conflict do nothing returning id into v; end if;
  -- Another site added the same name a moment ago.
  if v is null then select id into v from public.suppliers where organization_id = org and lower(name) = lower(supplier); end if;
  return v;
end $$;
