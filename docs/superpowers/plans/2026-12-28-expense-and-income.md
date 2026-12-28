# Expense and Income Implementation Plan

**Goal:** expenses and credit parties come off the sale, customers get a monthly ledger, and the dashboard shows cash in hand.
**Architecture:** one new migration changes the rules in `save()`; `src/lib/api/cash.ts` and `ledger.ts` hold the figures every screen and the PDF share; two pages show them.
**Spec:** ../specs/2026-12-28-expense-and-income-design.md

## Global Constraints
- Amounts are never rounded. All text goes through `t()` with Urdu and Sindhi. Never edit an applied migration.

## Review Focus
- A payment dated to a closed day counts on that day only, once, also when the day has two shifts.
- A credit sale after a price change uses the price that was picked.
- An expense larger than any account balance is accepted; one naming an account is saved without it.
- An open tab of the old version, sending an expense with no type, still saves (type Other).
- A saved old litre split no longer blocks closing a shift.

### Task 1: Database rules
- [ ] Tests in `tests/database/saving.mjs`: the five points above, manager before admin refused, credit sale by product and rate, received date in the future refused, account balance unchanged by an expense
- [ ] Migration `expense_and_income`: `transactions.category`, `transactions.received_on`, nullable `account_id` for expenses, `save_transaction`, `save_credit_sale`, `save_user`, `close_shift`, `account_balances`, `workspace`
### Task 2: Figures
- [ ] `tests/cash-in-hand.mjs`, then `cashInHand(db, site, range)`, `creditPurchases(db, rows)` in `cash.ts`; `customerMonth(db, customer, month)` in `ledger.ts`; `countingShift(db, r)` in `reportRange.ts`
### Task 3: Screens
- [ ] ExpensePage, IncomePage, RecordDialog forms, dashboard, daily report, PDF, shift report, alerts, menu, translations
### Task 4: Check
- [ ] `npm test`, `npm run test:db`, build, click through as the three roles in the test copy, update docs
