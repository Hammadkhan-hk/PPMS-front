# PPMS change history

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
