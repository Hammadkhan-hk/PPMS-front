# PPMS — Software Requirements Specification

Revision: 2026-12-22. Baseline: v23 plus unified dashboard filters, refined meter table, Next.js/MVVM framework migration and the agreed role split.
Owner: PPMS product owner. This file records implemented behavior; proposed backend work is explicitly marked. Update it alongside feature changes. See DATA_MODEL.md and CHANGELOG.md.

## Purpose and scope
Petrol Pump Management System supports station operations, metered fuel sales, packaged lubricant sales, non-fuel revenue, stock receipts, customer credit and cash/bank records. Next.js App Router, React 19/TypeScript, Recharts, lucide icons and theme CSS implement the current browser-local prototype using Model, ViewModel and View layers. Currency PKR; fuel in litres, dips in mm, lubricants in packs. PPMS branding, responsive navigation and light/dark themes are retained.

## Roles and access
[ROLE_ACCESS.md](ROLE_ACCESS.md) is the source of truth for roles. The app applies it from `src/lib/api/permissions.ts`, and checks it again when a form is submitted and when data is saved.
- SuperAdmin: everything in every organization, one active organization at a time. The only role that adds or changes organizations, sites and users. Account forms never offer SuperAdmin creation.
- Portal Admin: everything inside their own organization, except that users and sites are view only and there is no Organizations page. For managers in their organization they can also set a new password and turn the account off or on.
- Operation Manager: assigned site only. Sets up tanks and nozzles, receives fuel and lubricants, runs shifts and adds daily entries. Prices and accounts are view only.
- Dashboard, Nozzle & Meter Readings, Tanks, Products & Pricing and My profile open for a manager without an open shift. Other manager screens require one.
- Current login/session and site restrictions run in the browser. They are not server-enforced authorization. Production auth and row-level security are future requirements.

## SuperAdmin acceptance checks
All SuperAdmin acceptance criteria are **implemented** as of 2026-12-09:

1. ✓ **Implemented:** The seeded SuperAdmin signs in, manages organizations and Portal Admin accounts globally, and selects one active organization for operational pages. The organization management UI includes create, edit, and deactivate organization functionality. Only the SuperAdmin creates Portal Admin and Operation Manager accounts.
2. ✓ **Implemented:** The SuperAdmin creates organization-scoped sites and the Operation Manager accounts assigned to them. Portal Admins can view both, and can only change a manager's password and status (changed 2026-12-22). Dynamic site handling is complete: operational screens use organization-scoped site lists based on the active organization context.
3. ✓ **Implemented:** Inactive users and organizations cannot sign in or operate; legacy records migrate without loss and retain historical rates. The additive migration preserves the existing `ppms-hascol10-v1` localStorage key and all historical data.
4. ✓ **Implemented:** Organization saves merge only the selected organization's operational records and preserve unrelated organizations' records. Data isolation is enforced through client-side organization filtering.
5. ✓ **Implemented:** Portal Admin and manager restrictions remain browser-local demo checks, not production authorization. All role-based restrictions are **demo-only client-side checks**; they do not constitute production authorization, security, or access control. Production authorization requires Supabase Auth, row-level security (RLS), and server-side validation, which are explicitly future work (see Future work section below).

**Important:** The SuperAdmin role, organization management, and all role-scoped restrictions are implemented as **client-side demo features only**. These are not production-ready security controls. Server-side authorization, authentication via Supabase Auth, tenant isolation through RLS policies, and backend validation are future requirements and have not been implemented.

## Functional requirements
| ID | Area | Current behavior |
| --- | --- | --- |
| PLAT-01 | Application architecture | Next.js App Router hosts the application. Existing browser-local records and session restrictions remain client-side; no server authorization or storage migration is implied. Domain models/calculations, workspace ViewModel state and presentation Views have separate module boundaries. |
| AUTH-01 | Authentication | Browser-only email and password sign-in. The first run asks for the SuperAdmin password. The SuperAdmin sets passwords for other users, Portal Admins for managers in their organization, and everyone changes their own from My profile (8 characters or more). An account without a saved password cannot sign in. There is no reset by email. |
| AUTH-02 | Supabase session scaffolding | Supabase browser/server clients and request middleware are configured for cookie-backed session refresh. Without these settings the app still runs and skips the refresh. Existing browser login remains active; no Supabase sign-in, data query, server authorization or database migration is implemented. |
| SITE-01 | Sites/managers | SuperAdmin manages sites, manager accounts, assignments and status. Portal Admins view them, and can set a manager's password or turn a manager off or on. Site names are unique across organizations. |
| CAT-01 | Products | Fuel and packaged lubricants maintained separately; price history retained. Fuel price changes split readings into rate periods, preserving historical rates. |
| TANK-01 | Tanks | Admins and managers (own site) create, view, edit, turn off and delete tanks. A tank with a nozzle or past records cannot be deleted. A tank can be turned off only after its nozzles are turned off, and then takes no deliveries and needs no dip. Each nozzle links to a tank, product and site. |
| SHIFT-01 | Shift lifecycle | One open shift per site; explicit operating date independent of close timestamp. Closing checks nozzle final readings and physical tank dips. Reopen latest shift requires a reason and no other open shift. |
| METER-01 | Meter readings | Record closing/testing per nozzle and rate period; carry forward readings across shifts. Net litres = closing − opening − testing; revenue = net litres × recorded rate. |
| CASH-01 | Cash/credit | Per-product and shift litres summary: gross, credit, QR/card, own use/testing and residual cash. Inputs cannot produce negative cash. Testing initializes own use. |
| EXP-01 | Other expenses | Cash/credit screen opens the shared Expense transaction drawer tied to the selected open shift. Net cash after expenses uses cash litres valued at weighted recorded rate less all non-void shift expenses (cash and bank). Expense posting affects account balance once. |
| LUBE-01 | Lubricants | Pack-based sales, cash/account or customer credit; site stock and sale rate retained. No nozzle required. |
| NFR-01 | NFR | Admin facility setup (e.g. car wash, ATM, mart); site revenue entries track amount, received, due and account. |
| STOCK-01 | Stock | Reconcile physical tank dips against opening stock + receipts − net metered sales for shift. |
| RECV-01 | Receiving | Available to admins, and to managers for their own site. Separate Petrol, Diesel and Lubricants pages. Fuel: date, vehicle, order/invoice, product quantity, arrival/dip times, required/actual dip, difference, received, order quantity and shortage/excess. Supplier/delivery reference optional for fuel; required for lubricant receipts. |
| FIN-01 | Finance | Transactions, accounts/ledgers, customers/vehicles and receivables. Voiding preserves records and requires open related shift. Account balances derive from posted transactions, lubricant sales and NFR receipts. Meter revenue is not automatically a cash collection transaction. |
| HIST-01 | History | Change History page for SuperAdmin and Portal Admin (own organization). Shift reports, audit entries, price history and source/version history. These are not a general database rollback system. |
| DASH-01 | Admin dashboard | Site and period analytics, fuel graph, revenue breakdown, balances, receivables, station overview and recent transactions. Sales card, fuel volume, charts, station performance, transactions and expenses use the selected period. Cash/bank balances and receivables are cumulative positions through the end date, explicitly labelled As of. Live shift action buttons remain operational controls. Period expenses replace the live-stock attention widget. |
| DASH-02 | Manager dashboard | Minimal cards and graphs, assigned site only, shift open/close action. Last day is the default; all analytics follow the top range selection. Balances/receivables are cumulative through the end date. |
| DASH-03 | Meter report | Both dashboards use a single top period filter for meter and expense tables: Last day sales, Last 7 days, This month or inclusive custom dates. No separate Period selector in the report. Manager defaults to last day; manager cards/graphs follow the selected period. Last day includes closed shift IDs only. Admin honors selected site; manager only assigned site. |
| DASH-04 | Meter columns | Nozzle/product, opening, closing, testing, net litres, revenue. Group by nozzle and product; first opening and last closing in chronological shift order; original array order resolves same-shift rate segments. Show actual boundary dates and number of recorded business days/readings per nozzle; missing dates are never fabricated. Preset dates are resolved from the selected tab, not stale custom date fields. Dashboard totals and meter/expense reports share the shift-business-date predicate. Sum segment testing, net and recorded-rate revenue. Never calculate period revenue at today's rate. |
| DASH-05 | Missing/range data | Active nozzles without readings show dashes, not invented opening values. Historical readings remain even if nozzle inactive. No carry-forward from outside the range. Invalid/empty dates display an error and hide report results. Voided readings/expenses excluded. Open-shift readings included in custom ranges. |
| DASH-06 | Expense details | Meter summary and expense details are separate cards with individual headings, date labels and scroll areas. Both use the shared top filter. Expense total appears in its card header. Calculation help is expandable. Same range/site as meter table. Business date, shift, description, type, notes, site, payment method/account, reference and amount. All matching expenses shown, with count/total. Read-only report does not post or deduct money again. |

## Calculation contracts
- Gross metered litres = closing − opening. Net = gross − testing. Period net/revenue sum each rate segment; this also avoids assuming continuity across missing records.
- Cash litres = gross − credit − QR/card − own use/testing.
- Cash amount uses per-product weighted gross-litre rate; net after expenses subtracts posted Expense amounts.
- Receiving dip difference = actual dip − required dip.
- Actual received = product quantity ÷ required dip × actual dip. Required dip > 0.
- Shortage/excess = actual received − order quantity (negative shortage, positive excess).
- Customer outstanding = opening + credit sales − payments (including credit lubricant sales).
- Report date comes from linked shift.date; fallback businessDate/date supports legacy records. Shift close timestamp never decides sales day.
- Reports format two decimal places; calculations retain existing JS numeric precision. Exact decimal storage and rounding policy required for production.

## Acceptance checks for role access (2026-12-22)
1. Each role's menu, buttons and forms match ROLE_ACCESS.md. `tests/forms.mjs` and `tests/roles.mjs` cover the form and save rules.
2. A Portal Admin cannot add a user, edit a user's details or change a site, and can set a password or status only for managers in their own organization. A manager cannot change a price, reopen a shift or void an entry, even if the form is submitted directly.
3. Saving as one organization or site never changes another's records. Site names and sign-in emails are unique across all organizations.
4. The first run asks for the SuperAdmin password. No account accepts a built-in password.
5. Unreadable saved data is copied to `ppms-hascol10-v1-unreadable` before anything is written.

## Data and quality requirements
Preserve existing browser data on upgrades. One-time sample fixtures are tagged SAMPLE- and guarded by sampleDataVersion; never duplicate on reload. An additive demoWeekVersion=1 fixture adds eight business dates (previous seven days plus today at first load), varied petrol/diesel meter readings and expenses. Dedicated inactive demo history nozzles/tanks avoid adding live shift requirements. Existing records are preserved; fixture dates do not move on later reloads. Accessible labels, theme contrast, responsive horizontal table scrolling and readable 16px report values/14px headers. No unrelated screen redesign.

## Acceptance checks for range reports
1. Two days with differing rates show first opening/last closing and sum both rates correctly.
2. After-midnight entry uses shift business date; inclusive boundaries select expected rows.
3. Different site and void entries are excluded; assigned manager cannot select another site.
4. Empty/invalid range, inactive historical nozzle and active nozzle without readings handled explicitly.
5. Expense table uses identical dates and site; changing the top dashboard filter updates both tables alongside all period-based dashboard analytics.
6. Source docs and data-model mapping change in the same commit as functionality.

## Acceptance checks for Next.js MVVM migration
1. `npm run dev`, `npm run build` and `npm start` use Next.js App Router; production build completes with type checking.
2. The browser-only workspace initializes after client loading; no server-render path reads browser storage.
3. Existing `ppms-hascol10-v1` localStorage records, `fuelwise-theme` preference and `ppms-session` state remain readable without reset or conversion.
4. Existing calculation and fixture tests pass on Windows and POSIX systems.
5. Authentication and manager site limits remain browser-only and are not represented as production authorization.
6. No business entity, relationship, calculation, or persistence contract changes as part of this migration.
7. Supabase middleware refreshes cookie-backed sessions when configured; it does not restrict routes or replace browser-local login and storage.

## Future work (not implemented)
Supabase Auth, PostgreSQL relational schema, tenant/site RLS, server-side shift/posting validations, immutable audit records, migrations, backup/restore and transactional financial posting. The current browser state is not a production database. See DATA_MODEL.md for the proposed model and migration boundaries.

## Shared typography (2026-12-04)
All screens, admin and manager, auth and right drawers use src/typography.css: body/table/input 16px; labels/buttons/navigation 14px; metadata 13px; section titles 20px; drawer titles 24px; page titles 32px (28px mobile). Values use rem and respect the browser base font. Both themes share sizes. Local screen sizing overrides are prohibited. See UI_UX_AUDIT.md for findings and verification limits. Data model unchanged.

## Annotated UX refinements (2026-12-04)
Nozzle readings include subtotals of testing, net litres and revenue for displayed active nozzles in the open shift; void entries excluded. Opening/current cumulative meter counters are not summed. Cash/credit expense details show description, payment method/account, date, reference and optional notes. Add expense appears beside that section; cash settlement follows it above save controls. Logout uses a centered native modal dialog with explicit Cancel/Log out actions. Stored data and financial formulas unchanged.

Empty dashboard reports: if the selected period has no meter readings, show a centered “No data found” state instead of active-nozzle placeholder rows. Expense reports use the same centered state when empty. Empty states sit outside horizontal table scrollers and retain the selected dates. Mixed ranges with recorded readings still show relevant nozzle details.
