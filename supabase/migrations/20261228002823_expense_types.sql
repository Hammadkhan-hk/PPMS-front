-- More types of expense, taken from the pump's own daily expense sheet. The rest of the function is as before.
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
    perform private.need(category in (
      'Office', 'Maintenance', 'General supplies', 'Stationery', 'Site bike fuel', 'IT and communication', 'Sales promotion', 'Charity', 'Cash van', 'Construction', 'Head office', 'Franchise fee', 'Government fees', 'Social security',
      'Staff salary', 'Eid allowance', 'Sales target reward', 'Volume incentive', 'KPI reward',
      'Petrol discount', 'Diesel discount', 'Lubricant discount', 'Petrol rate difference', 'Diesel rate difference', 'Hi-Octane rate difference',
      'Bank transfer', 'JazzCash', 'Easypaisa', 'Fuel card', 'Credit card', 'QR code',
      'Other'), 'Choose a type of expense.');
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
