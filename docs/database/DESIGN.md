# PPMS database design

Status: approved by the product owner on 2026-12-22 and installed in Supabase the same day. The app reads and saves there.

The SQL is in `supabase/migrations`, one file per module, run in name order. The later files hold the shared rules, who can see what, the balances, saving, reading and sign-in.

## Main choices

- **Shared columns.** Records at a site carry `organization_id` and `site_id`. Links between tables include the site or organization, so the database itself refuses an account, customer, tank or shift from somewhere else.
- **Dates.** An entry has no business date of its own. It takes the date of its shift.
- **Nothing derived is stored twice.** Balances, amounts owed, lubricant stock and tank variance are views in the `balances` migration.
- **Posted entries never change.** Admins void them with a reason. Nothing is deleted, except a tank nobody has used. A deleted shift only gets the status `deleted`, and so do its posted entries. Balances count `posted` entries, so nothing in it counts. Anything new that reads readings, dips or shifts must leave out shifts with that status.
- **Access follows `docs/ROLE_ACCESS.md`**, using row level security for reading and `save()` for every change. Nobody can write to a table directly. Visitors who are not signed in have no access to any table.
- **Numbers.** Amounts are never rounded (decided by the product owner on 2026-12-22): Rs 1,234.567 is saved as Rs 1,234.567. Litres have 3 decimals and rates 4, so money has 7, which holds litres times rate exactly. Only received fuel litres are cut to 3 decimals, because that sum divides by the dip and may never end. Screens show the full amount, so a list always adds up to its total.
- **Ids** are random UUIDs, so the app can choose an id before saving, and a form sent twice is saved once. The Postgres skill prefers time-ordered ids for very large tables. A fuel station's volume does not need them, and Postgres 17 does not have them built in.
- **No index on who-did-it columns** (`created_by`, `voided_by` and similar). Users are never deleted and nothing searches by them.

## Decided by the product owner on 2026-12-22

- Fuel cash enters an account only when someone records a fuel collection.
- A credit customer belongs to one site.
- Amounts are kept exactly, with no rounding.

## What changed from the browser version

| Before | Now |
| --- | --- |
| Site names are unique across all organizations, because records point at the name | Unique inside one organization, because records point at an id |
| Supplier is typed text | `suppliers` table. A new name is added when it is first used |
| Fuel can be entered as a receipt and as a "Fuel Stock Receipt" transaction, and both add stock | `fuel_deliveries` changes stock, `supplier_bills` changes money, and the bill links to the delivery |
| Credit fuel sales are a type of transaction | Own table, `fuel_credit_sales`. References are unique within each table, not across them |
| Rent received is one running figure in one account | `rent_payments`, one row per payment |
| Opening tank stock and meters are overwritten at each shift | `shift_tank_dips.opening_litres` and `meter_readings.opening_meter` keep them per shift |
| A product with no history can change category | Category and fuel type are fixed. Turn the product off and add it again |
| Lubricant stock is stored twice | One figure per site, from `lubricant_adjustments`, deliveries and sales |

Also new: a customer, account, facility, tank or nozzle stays at the site it was added to.

## Saving

`save()` checks the role and site, then takes a lock on the site so two people cannot spend the same money or stock at once. It then runs the rules for that form:

- Opening a shift carries forward the last meters and dips. Closing needs a final reading for each active nozzle and a dip for each active tank.
- Opening a shift can also change prices at that site. No reading is split, because nothing has been sold yet.
- Only a site's latest shift can be deleted, because the next one starts from its meters and dips.
- A price change splits the readings in open shifts at the meter figure given, at the sites it applies to.
- `site_prices` holds a site's own price. A site without one uses `products.price`. Changing all sites sets `products.price` and clears the site prices. The history has one line per site.
- Credit limits, account balances, amounts owed, rent left to pay, tank capacity, tank stock and lubricant stock are checked before anything is saved.
- Collections and credit sales cannot be more than the shift's fuel revenue.
- A void follows the same limits: it is refused when an account, a tank or an amount owed would end up below zero.
- A delivery cannot be dated in the future.
- Rates come from the product or the reading, never from the form.

## Sign-in

- Accounts are made only by the Super Admin, through the `manage-user` Edge Function. A trigger refuses public sign-ups.
- Emailed reset and sign-in links are blocked by a trigger, so an open inbox cannot be used to take over an account.
- A new person chooses their password from a welcome email. `manage-user` makes that link itself, so the block above stays in place. It works once, for 3 days, and is never made for a Super Admin.
- The email goes out through Gmail on port 465, using the Edge Function secrets `GMAIL_USER` and `GMAIL_APP_PASSWORD`. Links open `https://ppms-app.vercel.app`; set the secret `APP_URL` if the address changes.
- Every read and save checks that the person's session still exists, so a new password set by an administrator signs them out at once.
- The first Super Admin is made by hand with `supabase/first-super-admin.sql`.

## Changing the database

1. Add a new file in `supabase/migrations`. Never edit one that is already applied.
2. Build a local copy and run the tests below.
3. Apply it to the live project, then run Supabase's security advisor.

`npm run test:db` needs a freshly built local Supabase on port 54321, with the Edge Function running. Set `DB` to its Postgres address and `PUBLISHABLE_KEY` to its key. The tests refuse to run on anything but a local database, because they write records.

## Checks run on 2026-12-22

On a local copy with the same Postgres version (17.12) and Supabase's own sign-in and API programs:
- 547 checks of the rules and roles, 37 of sign-in, and 57 steps in the running app as all three roles. All passed.

On the live project:
- Every table, column, rule, function, link and permission compared with the tested copy. All identical.
- Saving and reading as the Super Admin worked, and was undone afterwards. Visitors, direct table writes, public sign-ups and reset links were refused.
- Supabase's security advisor names only `rls_auto_enable`, Supabase's own helper. It cannot be called from outside. The performance advisor suggests indexes for links already covered by an index on the main column, or never searched (who created a record), and lists indexes as unused because there are no records yet.

Not checked: load, and restoring a backup.
