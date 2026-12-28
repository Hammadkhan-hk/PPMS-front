# PPMS data model

Revision: 2026-12-22. Records are in Supabase (Postgres). The tables, links and rules are defined in `supabase/migrations`, and [database/DESIGN.md](database/DESIGN.md) explains the choices. Sign-in is in Supabase Auth. Only the theme choice stays in the browser.

## How the app reads and saves
- `workspace(organization)` returns everything the signed-in person may see in one organization, in one answer. Row level security decides what is in it.
- `save(kind, entry)` is the only way to change a record. `kind` is the form's name, as in `src/lib/api/permissions.ts`. It checks the role, the site and the business rules, then saves everything together or nothing.
- The Edge Function `manage-user` handles what needs Supabase's secret key: new sign-ins, welcome emails, other people's passwords and email changes. A welcome link is kept only as a hash with its end time, in `auth.users.raw_app_meta_data.invite`, until it is used. It asks the database whether the person may do it.
- `usePPMSViewModel.ts` loads the workspace again after each save.

## Tables
The app keeps the shorter names it already used. `workspace()` translates them.

| In the app | Table | Main links |
| --- | --- | --- |
| organizations | organizations | |
| settings | sites | organization |
| users | profiles | Supabase Auth user, organization (none for SuperAdmin), site (managers only) |
| products | products | organization |
| priceHistory | product_prices | product, site (empty means all sites) |
| products.priceBySite | site_prices, or products.price for a site without its own | product, site |
| tanks | tanks | site, fuel product |
| nozzles | nozzles | tank, and its product |
| shifts | shifts | site |
| deleted (Super Admin only) | shifts with status deleted, and their entries | shift |
| deleteRequests | shift_delete_requests | shift |
| shifts.dips (litres), shifts.dipsMm (MM) | shift_tank_dips | shift, tank |
| meters | meter_readings | shift, nozzle, tank, product |
| allocations | shift_sales_splits | shift, product |
| customers | customers | site |
| customers.vehicles | customer_vehicles | customer |
| transactions | transactions, fuel_credit_sales, supplier_bills | shift, then account, customer, meter reading, supplier or delivery by type |
| fuelOrders | fuel_orders, one per site, fuel and day | site, product |
| receipts | fuel_deliveries, lubricant_deliveries | shift, tank or product, supplier |
| sales | lubricant_sales | shift, product, customer when on credit (account only on sales before 2026-12-29) |
| products.stockBySite | lubricant_adjustments, with deliveries and sales | site, product |
| accounts | accounts | site |
| facilities | facilities | site |
| nfr | rent_bills | shift, facility |
| rentPayments | rent_payments | shift, rent bill, account |
| suppliers | suppliers | organization |
| Change History page | audit_log | organization |

Site records also carry organization and site ids, so the database refuses links between different sites or organizations.

## Worked-out figures
These are views, never stored: `account_balances`, `customer_balances`, `supplier_balances`, `lubricant_stock` and `tank_reconciliation`. The screens work out the same figures from the workspace, and `tests/database/saving.mjs` checks that both agree.

## Dashboard and reports
- Records are filtered by their shift's business date, both ends included. Last day also limits them to the chosen closed shifts.
- For each nozzle and product, the report takes the first opening and last closing meter in shift and rate order, and adds up litres and revenue at the recorded rates. It never uses today's price for past sales.
- Balances and receivables are totals up to the end date, including opening balances. Records without a creation date in the report are treated as opening records.
- An expense has a `category` and no account, and `account_balances` leaves expenses out, older ones with an account too.
- `received_on` on a customer payment is the day the money came in. Reports use it instead of the shift's day.
- A planned order (`fuel_orders`) never changes stock. The app no longer shows or saves them since 2026-12-29. Zero litres deletes it, and the change history keeps it.
- `shift_sales_splits` is no longer filled in by the app and does not hold up closing a shift.
- Fuel meter revenue is not a bank receipt. Money enters an account only when someone records it.

## Known limits
- The workspace carries all of an organization's records each time. Several years of data will need paging.
- Reports use current names for products, sites and customers, not the names at the time.
