-- Figures worked out from the records every time, so they can never drift from them.
-- security_invoker: each view shows only what the person asking is allowed to see.

create view public.account_balances with (security_invoker = true) as
select a.id as account_id, a.organization_id, a.site_id, a.name, a.type,
  a.opening_balance
  + coalesce((select sum(case when t.type in ('customer_payment', 'fuel_collection', 'adjustment') then t.amount else -t.amount end)
              from public.transactions t where t.account_id = a.id and t.status = 'posted'), 0)
  + coalesce((select sum(t.amount) from public.transactions t where t.destination_account_id = a.id and t.status = 'posted'), 0)
  + coalesce((select sum(s.amount) from public.lubricant_sales s where s.account_id = a.id and s.status = 'posted'), 0)
  + coalesce((select sum(p.amount) from public.rent_payments p where p.account_id = a.id and p.status = 'posted'), 0)
  - coalesce((select sum(b.amount) from public.supplier_bills b where b.paid_from_account_id = a.id and b.status = 'posted'), 0) as balance
from public.accounts a;

create view public.customer_balances with (security_invoker = true) as
select c.id as customer_id, c.organization_id, c.site_id, c.name, c.credit_limit,
  c.opening_balance
  + coalesce((select sum(f.amount) from public.fuel_credit_sales f where f.customer_id = c.id and f.status = 'posted'), 0)
  + coalesce((select sum(s.amount) from public.lubricant_sales s where s.customer_id = c.id and s.status = 'posted'), 0)
  - coalesce((select sum(t.amount) from public.transactions t where t.customer_id = c.id and t.status = 'posted'), 0) as owed
from public.customers c;

create view public.supplier_balances with (security_invoker = true) as
select m.organization_id, m.site_id, m.supplier_id, sum(m.amount) as owed
from (
  select organization_id, site_id, supplier_id, amount from public.supplier_bills where status = 'posted' and paid_from_account_id is null
  union all
  select organization_id, site_id, supplier_id, -amount from public.transactions where status = 'posted' and type = 'supplier_payment'
) m group by m.organization_id, m.site_id, m.supplier_id;

create view public.lubricant_stock with (security_invoker = true) as
select m.organization_id, m.site_id, m.product_id, sum(m.packs) as packs
from (
  select organization_id, site_id, product_id, packs from public.lubricant_adjustments
  union all
  select organization_id, site_id, product_id, packs from public.lubricant_deliveries where status = 'posted'
  union all
  select organization_id, site_id, product_id, -packs from public.lubricant_sales where status = 'posted'
) m group by m.organization_id, m.site_id, m.product_id;

create view public.tank_reconciliation with (security_invoker = true) as
select d.organization_id, d.site_id, d.shift_id, d.tank_id, d.opening_litres, r.received_litres, s.sold_litres,
  d.opening_litres + r.received_litres - s.sold_litres as expected_litres,
  d.dip_litres,
  d.dip_litres - (d.opening_litres + r.received_litres - s.sold_litres) as variance_litres
from public.shift_tank_dips d
cross join lateral (select coalesce(sum(f.received_litres), 0) as received_litres from public.fuel_deliveries f
  where f.shift_id = d.shift_id and f.tank_id = d.tank_id and f.status = 'posted') r
cross join lateral (select coalesce(sum(m.net_litres), 0) as sold_litres from public.meter_readings m
  where m.shift_id = d.shift_id and m.tank_id = d.tank_id) s;

do $$ declare v text; begin
  foreach v in array array['account_balances','customer_balances','supplier_balances','lubricant_stock','tank_reconciliation'] loop
    execute format('revoke all on public.%I from anon, authenticated', v);
    execute format('grant select on public.%I to authenticated, service_role', v);
  end loop;
end $$;
