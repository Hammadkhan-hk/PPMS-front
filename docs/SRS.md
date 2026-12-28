# PPMS — Software Requirements Specification

Revision: 2026-12-22. Baseline: v23 plus unified dashboard filters, refined meter table, Next.js/MVVM framework migration, the agreed role split and the move to Supabase.
Owner: PPMS product owner. This file records implemented behavior. Update it alongside feature changes. See DATA_MODEL.md, database/DESIGN.md and CHANGELOG.md.

## Purpose and scope
Petrol Pump Management System supports station operations, metered fuel sales, packaged lubricant sales, non-fuel revenue, stock receipts, customer credit and cash/bank records. Next.js App Router, React 19/TypeScript, Recharts, lucide icons and theme CSS implement the app using Model, ViewModel and View layers. Records and sign-in are in Supabase. Currency PKR; fuel in litres, dips in mm, lubricants in packs. PPMS branding, responsive navigation and light/dark themes are retained.

## Roles and access
[ROLE_ACCESS.md](ROLE_ACCESS.md) is the source of truth for roles. The app applies it from `src/lib/api/permissions.ts`, and the database checks it again on every read and save.
- SuperAdmin: everything in every organization, one active organization at a time. The only role that adds or changes organizations, sites and users. Account forms never offer SuperAdmin creation.
- Portal Admin: everything inside their own organization, except that users and sites are view only and there is no Organizations page. For managers in their organization they can also set a new password and turn the account off or on.
- Site Manager: assigned site only. Sets up tanks and nozzles, receives fuel and lubricants, runs shifts and adds daily entries. Changes prices at that site. Accounts are view only.
- Dashboard, Nozzle & Meter Readings, Tanks, Shift History, Income, Products & Pricing and Settings open for a manager without an open shift. Other manager screens require one.
- Sign-in and all limits are enforced by Supabase, not only by the screens.

## SuperAdmin acceptance checks
All SuperAdmin acceptance criteria are **implemented** as of 2026-12-09:

1. ✓ **Implemented:** The SuperAdmin signs in, manages organizations and Portal Admin accounts globally, and selects one active organization for operational pages. The organization management UI includes create, edit, and deactivate. Only the SuperAdmin creates Portal Admin and Site Manager accounts.
2. ✓ **Implemented:** The SuperAdmin creates organization-scoped sites and the Site Manager accounts assigned to them. Portal Admins can view both, and can only change a manager's password and status (changed 2026-12-22). Dynamic site handling is complete: operational screens use organization-scoped site lists based on the active organization context.
3. ✓ **Implemented:** Inactive users and anyone in an inactive organization cannot sign in, read or save.
4. ✓ **Implemented:** Each organization's records are kept apart by row level security in the database.
5. ✓ **Implemented:** Role and site limits are checked in the database on every read and save (since 2026-12-22).

## Functional requirements
| ID | Area | Current behavior |
| --- | --- | --- |
| PLAT-01 | Application architecture | Next.js App Router hosts the application. Domain models/calculations, workspace ViewModel state and presentation Views have separate module boundaries. `src/lib/api/backend.ts` is the only file that talks to Supabase. Screens read one snapshot from `workspace()` and save through `save()`. |
| AUTH-01 | Authentication | Supabase sign-in with email and password. The SuperAdmin adds users, who choose their own password from a welcome email (AUTH-03), and can set passwords, Portal Admins set passwords for managers in their organization, and everyone changes their own from Settings (8 characters or more). Setting someone's password signs them out everywhere. People stay signed in after closing the browser, until they log out. |
| AUTH-02 | Closed sign-up and no email links | Nobody can create an account for themselves, and Supabase's emailed reset or sign-in links are blocked in the database. The welcome email (AUTH-03) is the only link. |
| AUTH-03 | Welcome email | Adding a user sends them an email through Gmail with a private link to choose their password. It works once, for 3 days, and ends when an administrator sets a password or changes the email. Only the SuperAdmin can send it, only to an active user who has never signed in, and never for a SuperAdmin account. |
| SET-01 | Settings | Every role: own profile and password, language, light, dark or the device's own look, privacy policy, terms and conditions, and version. Language and appearance are kept on the device. Accepted when both survive a reload and signing in as someone else on that device. |
| LANG-01 | Languages | English, Urdu and Sindhi for every text the app shows, including database messages, with the page from right to left in Urdu and Sindhi. Typed text, figures, "Rs", the PDF, exports and emails are not translated. Stored values stay English. Accepted when `tests/languages.mjs` passes and an export made in Urdu equals the English one. |
| SITE-01 | Sites/managers | SuperAdmin manages sites, manager accounts, assignments and status. Portal Admins view them, and can set a manager's password or turn a manager off or on. Site names are unique inside an organization. |
| CAT-01 | Products | Fuel and packaged lubricants maintained separately; price history retained. Each site can have its own price: a Site Manager changes their own site's, an admin one site's or all of them. A site without its own uses the shared price, which a new site also starts with. Accepted when a change at one site leaves the other sites' prices and readings alone. The kind (petrol, diesel, HOBC or lubricant) is chosen once. Lubricant stock is counted per site, and changing it by hand is saved as a correction. Fuel price changes split readings into rate periods, preserving historical rates. |
| TANK-01 | Tanks | Admins and managers (own site) create, view, edit, turn off and delete tanks. A tank with a nozzle or past records cannot be deleted. A tank can be turned off only after its nozzles are turned off, and then takes no deliveries and needs no dip. Each nozzle links to a tank, product and site. An admin can move a nozzle to another tank during a shift: its readings of the open shift go to that tank and fuel, at the site's price, and closed shifts stay as they are. A manager can move it only while the open shift has no reading for it. |
| SHIFT-01 | Shift lifecycle | One open shift per site; explicit operating date independent of close timestamp. Closing checks nozzle final readings and physical tank dips. Reopen latest shift requires a reason and no other open shift. |
| SHIFT-05 | Days in order | A manager can open only the day after the last shift, or another shift today once today has one. An admin may skip days. A shift lasts 24 hours from the site's opening time; two hours after that it is late, and the manager and Admin get an alert. Accepted when a missed day must be opened before today, and litres land in the day whose readings were entered. |
| SHIFT-06 | Entries for a past day | When the open shift is not for today, every shift screen and form says which day entries are saved to, and a late shift says when its readings should be from. A delivery takes the shift's day. createdAt and updatedAt always hold the real time; the shift report shows them, with when the shift was opened and closed. |
| SHIFT-02 | Price at opening | The Open shift form asks whether the price changed, and an answer is required when the site sells fuel. No: the old price stays and nothing is added to price history. Yes: a new price per fuel, for this site only; each price that differs is one line of history with old price, new price, who and when. Accepted when the whole shift sells at the new price and other sites keep theirs. |
| SHIFT-03 | Delete a shift | Super Admin and Admin delete a site's latest shift, open or closed, reason optional. When the latest is deleted, the one before it does not become deletable; the next shift opened does. Soft delete: the shift and its posted entries get the status deleted and stay in the database. Accepted when every balance, stock, meter and list is what it was before the shift, its references can be used again, and the Super Admin still sees it in Shift History. Refused when a hand correction of lubricant stock would leave less than zero packs. A price changed at opening stays. |
| SHIFT-04 | Ask to delete a shift | A Site Manager asks, reason optional, once at a time. Admins see waiting requests in the alerts (bell), on the Dashboard and in Shift History; the Super Admin in Shift History only. They delete or decline with an optional reason. The manager sees the answer for three days. |
| METER-02 | All readings at once | One full screen lists every active nozzle of the open shift by fuel. Nozzles left empty are not saved. Accepted when all typed readings are saved together, none is saved if one is refused (the message names the nozzle), readings never go into another shift than the one the screen was opened for, and leaving with unsaved figures asks first. |
| METER-01 | Meter readings | Record closing/testing per nozzle and rate period; carry forward readings across shifts. Net litres = closing − opening − testing; revenue = net litres × recorded rate. Once the open shift has a reading, a table shows net litres and current sale per fuel product, by the product's own name. FM is the total of those fuels; lubricants are not in it. The nozzle table has no total row. Accepted when FM equals the sum of the nozzle rows. |
| CASH-01 | Cash in hand | Total sale (fuel, lubricants, rent billed), less expenses, less credit parties, less rent and lubricants that were not received in cash, plus cash received from customers and cash received for earlier rent. The same lines on the dashboard, Expense page, shift report, daily report and PDF, from `cashInHand()`. Accepted when `tests/cash-in-hand.mjs` passes. |
| EXP-01 | Expense page | Replaces Cash and Credit Sales. Shows sales by product, a table of expenses with a type (running costs, staff, discounts and rate differences, paid by bank, card or phone, other; the list is `expenseGroups` in `src/lib/api/cash.ts`) and a table of credit parties (fuel in litres or lubricants in packs). Both come off the sale of the shift. An expense has no account and never changes a balance. |
| INC-01 | Income page | Customers with what they bought on credit, paid and still owe. One customer's month by day and product: credit amount, quantity, amount received, subtotal, and what is left to pay. An amount received can be dated to any day up to today, also a closed one, and counts on that day. It is typed in an open shift. |
| LUBE-01 | Lubricants | Pack-based sales, paid by cash or bank, or on customer credit; site stock and sale rate retained. A sale is added to the sale of its shift and has no account, so it never changes an account balance (sales saved before 2026-12-29 keep theirs). Paid by bank is taken off cash in hand. No nozzle required. |
| NFR-01 | NFR | Admin facility setup (car wash, mart, tire shop, kulfi shop or other); site revenue entries track amount, received, due and account. |
| STOCK-01 | Stock | Reconcile physical tank dips against opening stock + receipts − litres pumped for shift. Testing counts as pumped: it is not a sale, but it never goes back into the tank. Each dip needs both the measured litres and the dip in MM (0 or more, up to 3 decimals). Dips saved before 2026-12-24 have no MM. Gain (dip above expected) is green and loss is red, with + or − so colour is not the only sign. While a dip is being typed, the form shows the gain or loss as plain information, not in the style of an error. |
| STOCK-03 | Order planning | Per site, month and fuel, one line per day, with the sums of the pump's Order Planning sheet. The figures of all tanks of a fuel are added together. Total = stock + received, or + order while nothing is received and there is no dip. Remaining = total − sales − testing. Days of stock left = remaining ÷ average sales of the month's finished days (the last 30 finished days when the month has none). Gain or loss = dip − remaining, and % = that ÷ sales. Dip and gain or loss need a dip of every tank. Totals run from the first of the month. Average sales = total sales of finished days ÷ their number. Lines after the last shift are planned: the next day, and later days with an order, whose stock is an estimate at average sales. An order can be set from the open day (or the day after the last closed one) up to 60 days ahead, by every role within its reach, and never changes stock. Accepted when `tests/order-plan.mjs` passes. |
| RECV-01 | Receiving | Available to admins, and to managers for their own site. Separate Petrol, Diesel, HOBC and Lubricants pages. Fuel: date, vehicle, order/invoice, product quantity, arrival/dip times, required/actual dip, difference, received, order quantity and shortage/excess. Supplier/delivery reference optional for fuel; required for lubricant receipts. |
| FIN-01 | Finance | Transactions, accounts/ledgers, customers/vehicles and receivables. Voiding preserves records, requires open related shift, and is refused when it would leave an account, tank or amount owed below zero. Account balances derive from posted transactions, supplier bills and NFR receipts, and lubricant sales saved with an account before 2026-12-29. A Fuel Stock Receipt can bill a delivery already received, so its litres are not added to stock twice. Meter revenue is not automatically a cash collection transaction. |
| HIST-01 | History | Change History page for SuperAdmin and Portal Admin (own organization), showing the latest 1,000 changes. Written by the database for every change, and nobody can edit it from the app. |
| DASH-01 | Admin dashboard | Site and period analytics, fuel graph, revenue breakdown, balances, receivables, station overview and recent transactions. Income (total sale), expenses, credit parties and cash in hand are the first row of cards, fuel sold and customers owe the second. These cards, charts, station performance, transactions and expenses use the selected period. Cash/bank balances and receivables are cumulative positions through the end date, explicitly labelled As of. A Sales by product panel shows sale, quantity and share per fuel, lubricants, and non-fuel when there is any; the lines add up to the Income card. Live shift action buttons remain operational controls. Period expenses replace the live-stock attention widget. |
| DASH-02 | Manager dashboard | Minimal cards and graphs, assigned site only, shift open/close action. Last day is the default; all analytics follow the top range selection. Balances/receivables are cumulative through the end date. |
| DASH-03 | Meter report | Both dashboards use a single top period filter for meter and expense tables: Last day sales, Last 7 days, This month or inclusive custom dates. No separate Period selector in the report. Manager defaults to last day; manager cards/graphs follow the selected period. Last day includes closed shift IDs only. Admin honors selected site; manager only assigned site. |
| DASH-04 | Meter columns | Nozzle/product, opening, closing, testing, net litres, revenue. Group by nozzle and product; first opening and last closing in chronological shift order; original array order resolves same-shift rate segments. Show actual boundary dates and number of recorded business days/readings per nozzle; missing dates are never fabricated. Preset dates are resolved from the selected tab, not stale custom date fields. Dashboard totals and meter/expense reports share the shift-business-date predicate. Sum segment testing, net and recorded-rate revenue. Never calculate period revenue at today's rate. |
| DASH-05 | Missing/range data | Active nozzles without readings show dashes, not invented opening values. Historical readings remain even if nozzle inactive. No carry-forward from outside the range. Invalid/empty dates display an error and hide report results. Voided readings/expenses excluded. Open-shift readings included in custom ranges. |
| DASH-06 | Expense details | Meter summary and expense details are separate cards with individual headings, date labels and scroll areas. Both use the shared top filter. Expense total appears in its card header. Calculation help is expandable. Same range/site as meter table. Business date, shift, description, type, notes, site, payment method/account, reference and amount. All matching expenses shown, with count/total. Read-only report does not post or deduct money again. |
| DASH-07 | Tank stock | For the chosen dates, each tank shows opening, received, sold, closing, and gain or loss with its share of the litres sold. Sold includes testing litres. Opening + received − sold + gain or loss equals closing. Without a dip, closing is the expected stock and says so. Below it: opening balance, money in, money out and closing balance of the accounts. Transfers between accounts on screen are neither in nor out. |
| REP-01 | Daily report | Every role, own reach. One site and one day, or one shift when the day has several. Shown on screen before the PDF is downloaded; both come from `dailyReport()`. An open shift is marked, since its figures can change. Accepted when `tests/stock-report.mjs` passes and the closing balance equals the dashboard's cash and bank. |

## Calculation contracts
- Gross metered litres = closing − opening. Net = gross − testing. Period net/revenue sum each rate segment; this also avoids assuming continuity across missing records.
- Cash litres = gross − credit − QR/card − own use/testing.
- Cash in hand: see CASH-01. Expenses come off the sale once and never off an account.
- Receiving dip difference = actual dip − required dip.
- Actual received = product quantity ÷ required dip × actual dip. Required dip > 0.
- Shortage/excess = actual received − order quantity (negative shortage, positive excess).
- Customer outstanding = opening + credit sales − payments (including credit lubricant sales).
- Report date comes from linked shift.date; fallback businessDate/date supports legacy records. Shift close timestamp never decides sales day.
- Amounts are kept exactly and never rounded: litres have up to 3 decimals, rates 4 and money 7. Only received fuel litres are rounded, to 3 decimals, because that division may never end.

## Acceptance checks for role access (2026-12-22)
1. Each role's menu, buttons and forms match ROLE_ACCESS.md. `tests/database/saving.mjs` covers what each role can read and save.
2. A Portal Admin cannot add a user, edit a user's details or change a site, and can set a password or status only for managers in their own organization. A manager can change a price only at their own site, and cannot add or edit a product, reopen a shift or void an entry, even if the form is submitted directly.
3. Saving as one organization or site never changes another's records. Sign-in emails are unique across all organizations.
4. No account has a built-in password. Public sign-up and Supabase's own emailed links are refused. A welcome link that is wrong, used, expired or replaced is refused (`tests/database/signin.mjs`).
5. Sending the same form twice, for example after a dropped connection, saves it once.

## Data and quality requirements
The app has no sample records. Accessible labels, theme contrast, responsive horizontal table scrolling and readable 16px report values/14px headers. No unrelated screen redesign.

## Acceptance checks for range reports
1. Two days with differing rates show first opening/last closing and sum both rates correctly.
2. After-midnight entry uses shift business date; inclusive boundaries select expected rows.
3. Different site and void entries are excluded; assigned manager cannot select another site.
4. Empty/invalid range, inactive historical nozzle and active nozzle without readings handled explicitly.
5. Expense table uses identical dates and site; changing the top dashboard filter updates both tables alongside all period-based dashboard analytics.
6. Source docs and data-model mapping change in the same commit as functionality.

## Acceptance checks for Next.js MVVM migration
1. `npm run dev`, `npm run build` and `npm start` use Next.js App Router; production build completes with type checking.
2. The workspace loads after sign-in. No page is rendered on the server with someone's records.
3. The `fuelwise-theme` preference stays in the browser. Records saved in the browser before 2026-12-22 were test data. They are left there but no longer used.
4. Existing calculation and fixture tests pass on Windows and POSIX systems.
5. Authentication and site limits are enforced by Supabase.
6. No business entity, relationship, calculation, or persistence contract changes as part of this migration.
7. Supabase middleware refreshes the sign-in cookie. It does not restrict routes. The database refuses anyone who is not signed in.

## Future work (not implemented)
Tested backup and restore, load testing, and paging for sites with several years of records.

## Small animations (2026-12-22)
The sign-in picture and its two floating banners move in a loop (2026-12-23). All other motion only answers something the person does or shows a changed figure, lasts under 1.5 seconds unless something is loading or pointed at, and stays off when the device asks for reduced motion. Rolling dashboard figures always end on the exact amount and do not move the layout. Rules are in src/motion.css. Data model unchanged.

## Shared typography (2026-12-04)
All screens, admin and manager, auth and right drawers use src/typography.css: body/table/input 16px; labels/buttons/navigation 14px; metadata 13px; section titles 20px; drawer titles 24px; page titles 32px (28px mobile). Values use rem and respect the browser base font. Both themes share sizes. Local screen sizing overrides are prohibited. See UI_UX_AUDIT.md for findings and verification limits. Data model unchanged.

## Annotated UX refinements (2026-12-04)
Nozzle readings include subtotals of testing, net litres and revenue for displayed active nozzles in the open shift; void entries excluded. Opening/current cumulative meter counters are not summed. Logout uses a centered native modal dialog with explicit Cancel/Log out actions. Stored data and financial formulas unchanged.

Empty dashboard reports: if the selected period has no meter readings, show a centered “No data found” state instead of active-nozzle placeholder rows. Expense reports use the same centered state when empty. Empty states sit outside horizontal table scrollers and retain the selected dates. Mixed ranges with recorded readings still show relevant nozzle details.
