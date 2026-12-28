-- A lubricant sale is part of the sale of its shift, like fuel from a nozzle, so it no longer goes into an account.
-- Sales saved before keep the account they were paid into, so no balance changes.
alter table public.lubricant_sales
  drop constraint lubricant_sales_paid_or_owed,
  add constraint lubricant_sales_paid_or_owed check (num_nonnulls(account_id, customer_id) <= 1 and (customer_id is not null) = (method = 'Credit'));

create or replace function private.save_lubricant_sale(e jsonb, c private.context) returns uuid language plpgsql set search_path = '' as $$
declare p public.products; qty numeric := private.num(e, 'qty', 0); stock bigint; how text := coalesce(nullif(private.txt(e, 'method'), ''), 'Cash'); on_credit boolean := how = 'Credit'; customer uuid; price numeric;
begin
  select * into p from public.products where id = private.ref(e, 'product') and organization_id = c.org and category = 'lubricant' and status = 'active';
  perform private.need(p.id is not null, 'Choose a product.');
  perform private.need(how in ('Cash', 'Bank', 'Credit'), 'Choose how it was paid.');
  price := private.price_at(p.id, c.site);
  perform private.need(qty > 0, 'Enter a whole number of packs.');
  select coalesce(sum(packs), 0) into stock from public.lubricant_stock where site_id = c.site and product_id = p.id;
  perform private.need(qty <= stock, format('Only %s in stock at this site.', stock));
  if on_credit then
    customer := private.customer_at(e, c);
    perform private.check_credit(customer, qty * price, 'This sale would take the customer over their credit limit.');
  end if;
  insert into public.lubricant_sales (id, organization_id, site_id, shift_id, product_id, packs, rate, method, customer_id, notes)
  values (c.new_id, c.org, c.site, c.shift, p.id, qty, price, how, customer, private.txt(e, 'notes'));
  return c.new_id;
end $$;
