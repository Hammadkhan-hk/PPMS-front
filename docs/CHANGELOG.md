# PPMS change history

## 2026-12-29 — Daily report without cash and bank
- The Cash and bank section is gone from the daily report and its PDF. It repeated the balances of the Accounts page. Cash in hand stays.
- In the PDF, tank stock is below the meter readings on the last page. The text is larger, the amounts stand under each other and the totals are clearer. No database change.

## 2026-12-29 — Order Planning without orders
- A day shows only once its shift is opened. The day of an open shift is marked "Shift open, running" and starts from its opening stock.
- The order column, the Plan an order button and its form are gone. No database change.

## 2026-12-29 — Daily report PDF
- The nozzle readings are the last table of the PDF. Tank stock, sales, expenses, credit parties, cash in hand, and cash and bank are together on the first page. Every page has the heading and its page number, and the last page ends with lines for the site stamp and the site manager's signature. The figures are the same. No database change.

## 2026-12-29 — Lubricant sales without an account
Needs the database migration `20261228213433_sale_without_account.sql`, applied before the app goes live.
- Record lubricant sale no longer asks for an account. The sale goes into the sale of the shift and the sales by product, and does not change an account balance. Sales saved before keep their account.
- A sale paid by bank is still taken off cash in hand.

## 2026-12-29 — Gain or loss while recording a dip
- The Record tank dip form shows the gain or loss as plain information with an info icon, no longer in a red or green box. The tank cards and reports keep their colours. No database change.

## 2026-12-29 — Moving a nozzle during a shift
Needs the database migration `20261228211415_move_nozzle.sql`, applied before the app goes live.
- Super Admins and Admins can move a nozzle to another tank after a reading was recorded in the open shift. The reading moves too: tank stock, fuel and rate are corrected. Closed shifts do not change.
- It is refused when the fuel changes and litres of it are already sold on credit, when the new fuel's price changed during the shift, or when the tank does not hold enough.
- Site Managers are told to close the shift or ask an admin.

## 2026-12-29 — HOBC
Needs the database migration `20261228205037_hobc.sql`, applied before the app goes live.
- A product can be of type HOBC, next to Petrol, Diesel and Lubricant. HOBC deliveries have their own Receive HOBC page.

## 2026-12-28 — Facility types
- A facility is now a Car Wash, Mart, Tire Shop, Kulfi Shop or Other. The earlier types are gone. No database change.

## 2026-12-28 — Order planning
Needs the database migration `20261228002941_order_planning.sql`, applied before the app goes live and after `20261228002823_expense_types.sql`.
- New Order Planning page under Stock Reconciliation, for every role: each fuel's stock, order, received, day sales, dip, remaining, days of stock left, and gain or loss by day, as in the pump's Order Planning sheet. Tanks of the same fuel are added together.
- Orders can be planned from the open day up to 60 days ahead. They show how long the stock would last, and never change tank stock.
- Average sales is per finished day. The sheet divided by the date itself, which gave about 0 to 6 litres.

## 2026-12-28 — More types of expense
Needs the database migration `20261228002823_expense_types.sql`, applied before the app goes live.
- The expense form offers the types of the pump's own daily expense sheet, under headings: running costs, staff, discounts and rate differences, and money paid by bank, card or phone. The nine earlier types stay.
- Each type says what to write as the description, and descriptions used before for that type at the site are suggested.
- The commission on card sales is not a type. The bank keeps it out of the card sale, which already comes off cash in hand in full.

## 2026-12-28 — Expense and Income pages, cash in hand
Needs the database migration `20261227235429_expense_and_income.sql`, applied before the app goes live.
- Expenses come off the sale only. The form no longer asks for an account, and no expense changes an account's balance, including those saved before.
- Cash and Credit Sales is now Expense, with sales by product and two tables: expenses with a type, and credit parties. The litres table with own use, cards and testing is gone, and closing a shift no longer needs it.
- Credit can be added by product and litres, without choosing a meter reading, or by packs for lubricants.
- New Income page: each customer's month by day, with amounts received, subtotals and what is still to pay. A payment can be dated to any day up to today.
- Dashboard, shift report, daily report and PDF show income (total sale) and cash in hand, with the lines it is made of. Cash received from customers raises it on the day it was received; money received into a bank account does not.
- A site manager cannot be added before the organization has an active admin.

## 2026-12-26 — Expenses and sales breakdown after a shift closes, testing litres and tank stock
Needs the database migration `20261226153635_testing_leaves_the_tank.sql`, applied before the app goes live.
- The closed shift's report has cards for expenses and net cash after expenses. The daily report and its PDF show net cash after expenses at the top. It is the same figure as on Cash and Credit Sales.
- A site without a cash or bank account cannot save expenses. The alerts (bell) now say so: Admins and the Super Admin get a button to Accounts, and the Site Manager is told to ask the admin, in the expense form too.
- Testing litres never go back into the tank. They are still not a sale, but they now leave the tank's stock, so gain or loss no longer counts them as fuel still in the tank. The stock column is called "Sold and testing". Closed days show the new gain or loss too; their dips and opening stock stay.
- The shift report, the daily report and its PDF show how the fuel was paid for: cash, QR and card, credit, own use and testing, and net cash after expenses. Before, the saved breakdown was only on Cash and Credit Sales, which a Site Manager can open only during an open shift.
- The lines add up to the fuel through the meters. Testing entered on the readings is then taken off, which gives the fuel sales total.
- The reports say when a shift was closed without a saved breakdown, and that fuel cash is in Cash and bank only after a Fuel Collection.

## 2026-12-26 — Settings page, Urdu and Sindhi
No database change.
- Settings replaces My profile for every role, opened from the name at the bottom of the menu: edit profile, change password, language, appearance (light, dark or same as device), privacy policy, terms and conditions, and About PPMS.
- The whole app reads in English, Urdu or Sindhi, on the sign-in page too: menus, pages, forms, alerts, messages from the database and the browser's own notes on empty fields. Urdu and Sindhi run from right to left in Noto Naskh Arabic (`public/brand/fonts`, open licence), a little larger than English.
- Names, notes and references stay as typed, figures stay 1 2 3, and amounts stay Rs. The daily report PDF, exports and emails stay in English. Names typed in Urdu or Sindhi now show in the PDF; before, they were left out.
- The language and the appearance are remembered on the device, not in the account.
- Translations are in `src/lib/i18n/ur.ts` and `sd.ts`. `tests/languages.mjs`, part of `npm test`, fails when a text or a database message has none.
- The privacy policy and the terms name a contact once `privacyContact` in `src/config/app.ts` is filled in. Until then it sends people to their administrator.

## 2026-12-26 — Price when a shift opens, and deleting a shift
Needs the database migration `20261225234807_shift_price_and_delete.sql`, applied before the app goes live.
- Opening a shift asks whether the price changed. "No" keeps the old price. "Yes" takes a new price per fuel, for that site and the whole shift, and adds it to price history.
- Price history shows who changed each price.
- Super Admins and Admins can delete the last shift a site opened, open or closed, from Shift History. The shift before it cannot be deleted after that. A reason is optional. Everything in it stops counting, and balances, meters and stock go back to what they were before.
- Deleting is a soft delete. The Super Admin still sees deleted shifts and their figures in Shift History, marked Deleted.
- Site Managers can ask an admin to delete the latest shift. Admins see requests in the alerts (bell), on the Dashboard and in Shift History, and delete or decline. The Super Admin sees them in Shift History only.
- All meter readings can be entered on one full screen: every nozzle by fuel, with litres and sales while typing. They are saved together or not at all, and leaving with unsaved figures asks first. Recording one nozzle alone stays.
- Managers open days in order: the calendar only allows the day after the last shift, so a missed day cannot be skipped. Admins may skip days.
- When the open shift is for a past day, screens and forms say that everything is saved to that day. Deliveries take the shift's day, rent bills start with it, and price history shows which shift a price was for.
- A shift still open two hours after its 24 hours is late: the manager and Admin see it in the alerts.
- The shift report shows when the shift was really opened and closed, and when each entry was typed and changed. Shift History shows when each shift closed.
- Site Managers can open Shift History without an open shift.

## 2026-12-25 — Dropdowns, tidier pages and cards that come in
No database change.
- Every dropdown is now the same PPMS one (`components/ui/Select.tsx`, `src/select.css`): in the top bar, above tables and in all forms. It opens in PPMS colours with a tick on the chosen item, shows a second line where it helps (a tank's fuel, a shift's status), and works by mouse, touch and keyboard, including typing the first letters. A plain browser select stays underneath, so forms and required fields work as before.
- Opening a page brings its cards in one after another, and cards further down come in when scrolled to (`components/ui/PageContent.tsx`). Small cards lift and draw a line along the top under the pointer. Nothing moves for people who ask their device for less motion, and nothing replays when only the figures change.
- Tabs inside a page slide to the next view, with the line under them and the card's height following (`components/ui/Tabs.tsx`, `components/ui/Swap.tsx`). Opening a customer or a shift report, other dates on the dashboard, another site and expense details are animated too.
- Fixed: "Rs" on its own line in the cards; an empty fourth place next to three cards; an oversized search box; tables cut off with no hint that there is more to see; small, uneven action icons; "Closed" shown as a warning; every word of a label in capitals; "SuperAdmin"; user emails squeezed beside names; "Switch to this" on the organization already open; empty-table messages off centre.
- Phones: organization and site have their own full row, the period buttons and filters line up, and the footer scrolls with the page instead of covering it.

## 2026-12-25 — Daily report and tank stock
Needs the same database migration as the entry below (`20261224223001_site_prices.sql`), which now also sends each shift's opening stock to the app.
- New Daily Report page for every role: one day at one site, or one shift of it, with stock, gain or loss, nozzle readings, sales, expenses, and cash and bank. "Download PDF" makes the same sheet as an A4 file in the browser.
- Dashboard: a Tank stock panel for the chosen dates, with opening and closing balance and money in and out.
- Testing litres go back into the tank, so they are not sold and do not count as gain. (Changed 2026-12-26.)
- New packages: jspdf and jspdf-autotable. They load only when a PDF is made.

## 2026-12-24 — Site Manager and prices per site
Needs the database migration `20261224223001_site_prices.sql`, applied before the app goes live.
- Site Managers can change fuel and lubricant prices at their own site, with or without an open shift. They cannot add or edit products.
- Each site can have its own price. Admins choose one site or all sites when they change a price. Prices stay as they were until someone changes one.
- Price history shows the site, and managers see it for their own site.
- The Operation Manager role is now called Site Manager on every screen, in the Users export and in search. Only the name changed: accounts and access are the same, and the database still stores `operation_manager`.

## 2026-12-24 — Sales by product, FM and dip in MM
Needs the database migration `20261223230604_tank_dip_mm.sql`, applied before the app goes live.
- Dashboard: a "Sales by product" panel under the four cards shows one bar split by product, with each product's sale, quantity and share, for the chosen dates. Rent has its own line when there is any, so the lines add up to the total.
- Meter readings: a "Current sale by product" table shows net litres and sale per fuel, with FM as their total. It appears once the shift has a reading. Lubricants are left out. The nozzle table above it no longer has a Total row.
- Each product keeps one colour on all dashboard charts. The old blue and green were hard to tell apart.
- Record tank dip: a required "Dip (MM)" box, saved with the dip and shown on the tank card and in the stock export. Earlier dips have none.
- Gain is green and loss is red, on the tank card and in the form while typing.

## 2026-12-23 — Footer
- Removed the "Brand guide" and "Logo artwork" links from the footer. The files are still in `public/brand`.
- The footer and the sign-in page now show "Every litre counted. Every rupee clear." and "Copyright © 2026 PPMS. All rights reserved." The year follows the calendar.
- Removed "Records are saved online" from the footer.

## 2026-12-23 — Sign-in page
- The two floating banners are back beside the station picture. They were removed in the 2026-12-22 clean-up.
- The station picture now plays in a loop: a car drives in, the pump screens light up, fuel flows and the car drives off. It no longer waits for typing. It stays still when the device asks for less motion.

## 2026-12-22 — Security and bug review
Needs the database migration `20261222210314_review_fixes.sql`, applied before the app goes live.
- When an administrator sets a new password, the person is signed out at once everywhere. Before, an open screen kept working for up to an hour.
- An entry can no longer be voided when that would leave an account, a tank or an amount owed below zero. The message says what to void first.
- A lubricant stock correction sent again after a dropped connection counts once.
- Editing a lubricant shows the stock of the chosen site. With several sites it showed the total of all of them, and saving would have added that to one site.
- Stock on the products and lubricant sales pages follows the site chosen at the top.
- Search no longer matches hidden record codes.
- Billing rent asks for an account only when money was received.
- A delivery cannot be dated in the future.
- The browser may only load from and send to PPMS and its own database, and the sign-in cookie only travels over a secure connection.
- Updated postcss, a build tool with known weaknesses.

## 2026-12-22 — Small animations
- Sign-in page: a car drives in once the email is typed, the pumps light up with the password, and fuel flows while signing in.
- Dashboard: the figures roll to their new value like a pump counter, and the chosen period slides across.
- Stock Reconciliation: tank levels fill up, and ripple when pointed at or tapped.
- Small responses on buttons, the bell, the theme switch, confirmations, errors and the "Saved" tick.
- They live in `src/motion.css` and `src/components/ui/RollingFigure.tsx`. They stay still when the device asks for less motion, and never change a saved figure.

## 2026-12-22 — Welcome emails
- A new user gets an email from the PPMS Gmail account with a private link to choose their own password. The Add user form no longer asks for a password.
- The link works once, for 3 days. A new password or email set by an administrator ends it. The SuperAdmin can send a new one from "Set new password" until the person has signed in.
- If the email cannot be sent, the user is still added and the screen says why.
- Supabase's own emailed sign-in and reset links stay blocked, and no link can be made for the SuperAdmin.

## 2026-12-22 — Footer
- The footer stays at the bottom of the window on every page, also while scrolling. Messages such as "Saved" appear above it.

## 2026-12-22 — Records and sign-in moved to Supabase
- Records are saved in a Supabase database, so everyone sees the same figures from any device. Records kept in a browser before this were test data and are not carried over.
- Sign-in uses Supabase. People stay signed in until they log out. Public sign-up and emailed reset links are blocked.
- Role and site limits are checked by the database on every read and save, not only by the screens.
- Amounts are never rounded, and screens show them in full.
- A customer, account, facility, tank or nozzle stays at the site it was added to. A product's kind (petrol, diesel or lubricant) is chosen once.
- Lubricant stock is counted per site. Changing it by hand is saved as a correction.
- A Fuel Stock Receipt can bill a delivery already received, so its litres are not added to stock twice. Payments for one rent bill can go into different accounts.
- Change History is written by the database and shows the latest 1,000 changes.
- Removed the sample records and the old browser storage code and tests. Added `npm run test:db`.

## 2026-12-22 — Turning tanks off
- Added the missing button to turn a tank off or on (TANK-01). A tank can be turned off only after its nozzles are, and a nozzle can be turned on only while its tank is on. Fuel cannot be received into a tank that is off.

## 2026-12-22 — Role split, security and screen fixes
Roles
- Added docs/ROLE_ACCESS.md as the source of truth for roles. The rules live in `src/lib/api/permissions.ts` and are checked on screen, on submit and on save.
- Portal Admins now only view users and sites, except that they can set a new password for a manager in their organization and turn that manager off or on. Operation Managers can set up tanks and nozzles, receive fuel and lubricants, and view prices, all for their own site.
- Added a Change History page for SuperAdmin and Portal Admin.

Sign-in
- Removed the built-in password, the pre-filled SuperAdmin login and the reset screen that never saved anything. The first run asks for the SuperAdmin password. Users without a saved password need one from the SuperAdmin.
- Added Change password to My profile.
- Fixed changes to the first admin account being undone, and duplicate emails locking people out.

Records and figures
- Site names are unique across organizations, and saves cannot touch another organization or site.
- Fixed price changes made before the first reading, leftover customers and transfer accounts on transactions, lost rent due dates, and closed shifts whose sales split could still be edited.
- Stock checks count fuel receipts. Inactive tanks no longer block closing a shift.
- Dates follow Pakistan time after midnight. Fixed sample dates from November 2026 are gone.
- Unreadable saved data is kept. A full browser store shows an error instead of losing the save.
- CSV exports cannot run as spreadsheet formulas.

Screens and code
- Forms keep typed text when a message or theme change redraws the page. Dialogs close with Escape and return focus.
- Fixed figures running outside their cards on phones, missing fuels in the admin chart and wrong site counts. Reworded labels and messages.
- Split the main screen file into smaller files under `src/components` and `src/lib/api`. Removed unused login styles.
- Added error and not-found pages, and security headers. The app starts without Supabase settings.
- Existing saved records and past rates are not converted or reset. All role limits still run only in the browser.

## 2026-12-22 — Operation Manager dialog crash
- Fixed a crash when an Operation Manager opened Record reading, Review & close shift, or any other dialog for an existing record. The manager view now includes the manager's own organization, which those dialogs look up.
- Managers still see only their own organization and site. Calculations, stored records and permissions are unchanged.

## 2025-01-11 — Next.js fullstack refactor
- Refactored project structure to follow Next.js fullstack best practices: enabled TypeScript strict mode, reorganized folders per nextjs-fullstack.md, added Redux Toolkit store infrastructure, fixed React key warnings.
- No behavior changes; all existing functionality preserved.

## 2026-12-09 — Supabase session scaffolding
- Added Supabase SSR/browser client helpers and middleware to refresh cookie-backed sessions.
- Configured local Supabase URL and publishable key; `.env*.local` files are ignored by Git.
- Demo login, browser-local records and client-only authorization remain unchanged. No database or business model migration.

## 2026-12-09 — SuperAdmin and organization roles
- Added a demo-only SuperAdmin, organization-scoped Portal Admin, and site-scoped Operation Manager hierarchy.
- Preserved `ppms-hascol10-v1`, existing nested records, historical rates and the existing Portal Admin login through an additive organization migration.
- Added organization switching, organization/site/account management, dynamic site selectors and role-aware save merging.
- **Completed organization management UI:** SuperAdmin can create, edit, and deactivate organizations through dedicated management screens. Organization status (Active/Inactive) controls sign-in eligibility and operational access.
- **Completed user creation with role-scoped permissions:** SuperAdmin creates Portal Admin accounts (organization-scoped). Portal Admin creates Operation Manager accounts (site-scoped). Role hierarchy enforced through client-side UI controls.
- **Completed dynamic site handling:** Operational screens (Receiving, Shift Sales, Tanks, etc.) use organization-scoped site lists. Site selectors filter based on the active organization context, ensuring data isolation between organizations.
- **Applied imported Next.js rules:** Integrated Next.js App Router best practices from `.kiro/steering/` files to maintain proper Server/Client Component boundaries, avoid hydration mismatches, and follow React 19 conventions.
- Explicitly retained browser-local demo restrictions only; no Supabase Auth, relational tenant migration, RLS or server-side authorization was added.

## 2026-12-08 — Next.js App Router and MVVM structure
- Replaced the Vite entry point with Next.js App Router and client-loaded browser workspace.
- Separated browser-backed workspace/session/theme lifecycle into a ViewModel; retained existing domain model and screen Views.
- Preserved the current localStorage key, stored record shape, session behavior, calculations and client-only authorization limitations.
- Renamed the report View to avoid a Windows case-insensitive collision with its calculation module; made test build outputs portable across operating systems.
- Updated SRS/data-model architecture notes. No business entities or relationships changed.

## 2026-12-04 — Separate report cards
- Redesigned meter summary and expense details as independent cards with matching date labels, icons and scroll areas.
- Expense total moved to card header; meter calculation notes are expandable.
- Date logic, calculations and stored data unchanged.

## 2026-12-04 — Whole-dashboard date scope
- Both admin and manager sales cards, charts, meter/expense tables and period summaries follow the top filter.
- Cash/bank and receivables show positions through the selected end date.
- Station shift status and recent transactions use the selected period; live attention replaced with period expenses.
- Manager shift controls remain available independent of report dates.

## 2026-12-04 — Consistent dashboard ranges
- Resolve preset dates directly from selected period; stale custom dates cannot override Last 7 days.
- Share business-date filtering across dashboard totals and meter/expense reports.
- Show recorded-day/readings coverage per nozzle to distinguish incomplete data from the selected window.
- Preserve all stored records.

## 2026-12-03 — Dated report demo data
- Added eight dated reporting days ending on the first-load Pakistan date, with varying petrol/diesel meter readings, stored rates and expenses.
- Additive migration with stable IDs and one-time marker; preserves existing records. Dedicated inactive history assets do not add live shift tasks.
- Verified top-filter report date inputs and different range totals.

## 2026-12-03 — Unified dashboard filter
- Removed report-local Period control; both tables follow top dashboard date/site selection.
- Added the same top filter to manager dashboard, retaining last-day cards/graphs.
- Last day reports restrict records to closed shifts.
- Refined meter table spacing, numeric alignment, closing label, boundary dates and totals.

## 2026-12-03 — Dashboard period reports
- Added shared meter and expense report to admin and manager dashboards, assigned-site scoped for managers.
- Last operating day default and inclusive custom dates; first opening/last closing with boundary dates, testing/net/revenue totals using stored rates.
- Expanded expense detail rows and totals; excluded void records.
- Kept manager last-day cards/graphs unchanged.
- Corrected hardcoded date presets to calculate from current Pakistan date.
- Added SRS and current/future relational data model; no Supabase integration or stored-data reset.

## Prior baseline — published version 22
Linked sample records, expense entry from cash/credit screen, browser-local operational management, receiving calculations, manager role and PPMS branding. Historical source versions remain the authoritative record of earlier changes.

## 2026-12-04 — Global typography system
- Applied UI UX Pro Max readable-size/hierarchy guidance after a source audit.
- Removed legacy independent font-size rules and unified page, table, form, navigation and chart sizes through semantic rem tokens.
- Added wrapping/minimum control heights to accommodate readable text without mobile shrinking.
- Added typography audit and maintenance rules; data model/calculations unchanged.

## 2026-12-04 — Annotated layout fixes
- Centered revenue donut text within the chart hole and shortened sidebar workspace labels.
- Added testing/net litres/revenue subtotals beneath active nozzle readings; meter counter totals intentionally omitted.
- Moved Add expense next to shift expenses; improved disclosure with method/account/date/reference/notes and aligned amounts.
- Moved cash settlement after expense details immediately above save controls.
- Logout now uses a centered native modal dialog with Cancel, Log out, Escape dismissal and focus restoration.

## 2026-12-08 — Empty custom-range reports
- Meter and expense cards show centered No data found states for empty ranges.
- Avoid active-nozzle placeholder rows when no reading exists within the selection; center empty content in the visible card on narrow screens.
