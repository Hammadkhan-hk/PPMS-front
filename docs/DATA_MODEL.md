# PPMS data model

Revision: 2026-12-22. Current implementation uses Row (Record<string, any>) and localStorage key ppms-hascol10-v1. Session selection uses sessionStorage. Next.js App Router provides routing; src/lib/api/ holds browser data, calculations, form rules and role rules, usePPMSViewModel.ts owns workspace/session/theme state and persistence, and src/components plus src/app hold presentation and routing. Supabase browser/server client helpers and cookie-session refresh middleware are configured, but the app does not yet use Supabase for sign-in, data access, authorization or persistence. No business entity or relationship changed. This document maps existing structures to a proposed relational design; no SQL migration is installed.

## Entity mapping
The implemented demo workspace adds an organizations collection, organization IDs on sites and organization-owned operational records, and normalized users with role, organization scope and optional manager site assignment. Existing `ppms-hascol10-v1` records migrate additively; missing ownership derives from the legacy site or the single seeded organization. This remains browser-local data, not authorization.

**Note:** This is a **browser localStorage demo schema**, not a relational database. The current implementation stores data in `localStorage` with key `ppms-hascol10-v1`. All entity relationships and foreign key constraints described here represent the **proposed** relational model for future PostgreSQL migration, not currently enforced database relationships. Production migration to PostgreSQL with proper foreign key constraints, indexes, and relational integrity is future work.

### Sign-in records (browser only)
Each user or profile may have `credential`: { salt, iterations, hash }, a PBKDF2-SHA-256 hash of the password. New passwords use 600,000 iterations. Records saved before 2026-12-22 have no `iterations` and are read as 100,000. A record without a credential cannot sign in. Never migrate these to a production database.

If the saved workspace cannot be read, its text is copied to `ppms-hascol10-v1-unreadable` and kept.

### Organizations entity (implemented in browser localStorage)
The `organizations` collection contains:
- **id**: string (UUID format) — unique organization identifier
- **name**: string — organization name
- **status**: 'Active' | 'Inactive' — organization status

**organizationId foreign key relationships:**
- `users.organizationId → organizations.id` (null for SuperAdmin role, which has global access)
- `settings.organizationId → organizations.id` (sites are organization-scoped)
- `products.organizationId → organizations.id` (product catalogs are per organization)
- All operational tables include `organizationId → organizations.id`:
  - `shifts.organizationId`
  - `meters.organizationId`
  - `allocations.organizationId` (sales allocations)
  - `accounts.organizationId`
  - `customers.organizationId`
  - `transactions.organizationId`
  - `sales.organizationId` (lubricant sales)
  - `facilities.organizationId` (NFR facilities)
  - `nfr.organizationId` (NFR entries)
  - `receipts.organizationId` (stock receipts)
  - `tanks.organizationId`
  - `nozzles.organizationId`

All proposed business tables receive UUID id, organization_id, created_at, updated_at, created_by. Site-scoped tables also receive site_id. Current site references are names, not stable foreign keys; migrate through an explicit name → site UUID mapping.

| Browser collection | Proposed table | Principal fields and relationships |
| --- | --- | --- |
| organizations | organizations | id (UUID), name, status (Active/Inactive). Added 2026-12-09 for SuperAdmin multi-organization support. |
| profile/users | profiles, site_memberships | auth_user_id → Supabase Auth, name, email, phone, role (superadmin/admin/operation_manager), organization_id → organizations (null for SuperAdmin), status; membership site_id → sites. Never migrate demo passwords as production credentials. |
| settings | sites | organization_id → organizations, name, address, operating start time, status; manager assignment through membership. |
| products | products | organization_id → organizations, category Fuel/Lubricant, name, code, brand, pack, price, status; catalog per organization. |
| priceHistory | product_prices | product_id, old_price, price, effective_at, reason, actor. |
| tanks | tanks | site_id, product_id → fuel product, name, capacity_litres, opening_litres, status. |
| nozzles | nozzles | site_id, tank_id, product_id, name, opening_meter, status. |
| shifts | shifts | site_id, business_date (current date), opened_at (start), closed_at (end), status, operator, notes. |
| shifts.dips | shift_tank_dips | shift_id, tank_id, physical_litres; unique shift/tank pair. |
| meters | meter_readings | site_id, shift_id, nozzle_id, tank_id, product_id, segment_sequence, opening, closing, testing, rate, final, status. Derived net_litres and revenue. |
| allocations[shift][product] | sales_allocations | shift_id, product_id, credit_litres, card_litres, own_use_litres. Unique shift/product pair; cash derived. |
| accounts | accounts | site_id, name, type Cash/Bank, bank details, opening_balance, status. |
| customers | customers | site_id, name, contact, phone, credit_limit, opening_balance, terms_days, status. |
| customers.vehicles | customer_vehicles | customer_id, registration, type, driver, phone. |
| transactions | transactions | site_id, shift_id, business_date, type, party/description, amount, account_id, destination_account_id, customer_id, vehicle_id, meter_id, qty, rate, method, reference, notes, status. Optional references depend on transaction type. |
| sales | lubricant_sales | site_id, shift_id, product_id, qty, rate, method, account_id or customer_id, status. |
| facilities | nfr_facilities | site_id, name, type, tenant, rent, start/end, due day, status. |
| nfr | nfr_entries | site_id, shift_id, facility_id, period, amount, received, account_id, due date, status. |
| receipts | stock_receipts | site_id, shift_id, business_date, receipt_date, kind, product_id, tank_id (fuel), qty, order_qty, product_qty, required_dip, actual_dip, arrival_time, dip_time, vehicle_number, order_ref, invoice_number, supplier, reference, status. |
| products.stock/stockBySite | stock_movements / inventory view | Product/site opening, incoming receipt, outgoing sale and adjustments. Replace duplicated mutable totals with movement-derived quantities. |
| audit | audit_events | organization_id, site_id, actor_user_id, entity_type/id, action, timestamp, before/after and reason; append-only server generated. |
| sampleDataVersion, demoWeekVersion, demoWeekEndDate | migration metadata | Prototype fixture marker only; exclude fixtures from production import unless explicitly selected. |

## Relationships and constraints
- Organization owns sites and products; membership authorizes site access.
- Site owns shifts, tanks, nozzles, accounts, customers, facilities and all operational records.
- Nozzle tank/product/site must agree; reading nozzle/tank/product/site must match its shift site. Prevent cross-site references at DB level, not just UI.
- One open shift per site (partial unique index on site_id where status='Open'). Posting and closing must lock the shift in a transaction to prevent races.
- Reading closing >= opening, testing >= 0 and <= gross, rate >= 0. Unique shift/nozzle/segment_sequence; preserve segment order on import from current array order.
- Dips, sales allocations and readings cannot be changed in a closed shift except through an authorized audited reopen/correction process.
- Quantities/dips use numeric(18,4); money/rates use exact numeric, with agreed rounding when posting. Times use timestamptz; business_date is date in Asia/Karachi context. Arrival/dip input is currently time-only; confirm next-day deliveries before designing timestamp conversion.
- Fuel receipt required_dip > 0, product_qty/order_qty > 0, actual_dip >= 0. Supplier/reference nullable for fuel, required for lubricant.
- Unique transaction references scoped to organization according to existing validation; confirm desired accounting reference policy before migration. Retain void records and reason/actor.
- Current transaction types: Expense, Fuel Stock Receipt (legacy), Customer Payment, Customer Credit Fuel Sale, Supplier Payment, Fuel Collection, Transfer, Adjustment. Do not import a legacy receipt twice if it also exists in receipts.

## Derived views
meter_period_summary: filter linked shift business_date inclusively and site membership; partition by nozzle/product, take first opening/last closing by business_date, opened_at, segment_sequence; sum testing and (closing-opening-testing), and sum segment net*rate. Include active nozzles with no readings as null boundaries. Do not use mutable product price for historical revenue.

Report queries accept the shared top dashboard date range; Last day additionally restricts to the selected closed shift IDs. No persisted model changes are needed for this UI filter. All period-filtered dashboard records use the same business-date predicate as the report. Recorded-day coverage is derived from distinct shift business dates.

expense_period_detail: posted Expense transactions with linked account, shift business_date, method, description/notes/reference. Aggregate amounts without creating postings.

account_balance: opening + explicit account movements, NFR received and cash lubricant sales. Fuel meter revenue and litre allocations are not independently bank receipts; prevent double counting. A future balanced ledger design needs explicit approval and reconciliation before replacing these rules.

## Supabase implementation plan (future)
1. Confirm organization ownership, membership cardinality, accounting rules and rounding policy.
2. Create versioned migrations, UUID mapping and constraints; import a backup through staging with row counts, links, balances and sample exclusions validated.
3. Use Supabase Auth invites/reset. No browser-managed passwords in database profiles.
4. Enable RLS on every exposed table. Admin requires active organization membership; manager requires active site membership and permitted action. Catalog reads limited to organization. Prevent role escalation and reassignment by managers. Never expose service-role keys in the app.
5. Implement posting, price split, closing/reopening, stock receipt and void through atomic database functions/server actions; derive authoritative actor from auth.uid(). Audit transactionally.
6. Replace storage calls with typed repositories and generated database types. Keep presentation/components independent of persistence. Explicit migration must avoid overwriting existing browser data.
7. Test cross-tenant/site denial, inactive users, concurrent posting/close, idempotency, financial reconciliation, backup and restore before production cutover.

## Dashboard balance cutoff
Balances and receivables include opening balances plus non-void ledger movements through the selected end business date, not only movements after the start. Last-day mode excludes open shifts on that end date. Master records lacking creation dates are treated as existing opening records; historical master-data snapshots are not available in this prototype.

## Current gaps to preserve transparently
Browser filtering is not security. Existing records lack stable tenant IDs and explicit rate-segment timestamps. Some status handling and historical snapshot fields are implicit. Reports must preserve original sequence, and migration must not invent missing chronology. Numeric types are not runtime-schema validated throughout the app. These are migration tasks, not claims of implemented backend guarantees.
