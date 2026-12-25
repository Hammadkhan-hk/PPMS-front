# Price at shift opening, and deleting a shift: plan

Spec: `docs/superpowers/specs/2026-12-26-shift-price-and-delete-design.md`. Carried out in one session, tests first.

1. **Database** (`supabase/migrations/20261225234807_shift_price_and_delete.sql`, tests in `tests/database/saving.mjs`)
   - `Open shift` accepts `price_<product id>`. `Delete shift` (admins, row = shift), `Ask to delete shift` (managers, row = shift), `Decline deletion` (admins, row = request), each with optional `notes`.
   - `workspace()` adds `deleteRequests`, `priceHistory.by`, and deleted shifts with their entries for the Super Admin only.
2. **App data** (`backend.ts`, `permissions.ts`, `operations.ts`): `splitDeleted()` moves deleted shifts and their entries to `workspace.deleted`, so no screen can count them. `latestShift()` says which shift may be deleted.
3. **Screens**: price question in `RecordDialog.tsx`; delete, ask and decline in `RecordDialog.tsx`, `ShiftDeletion.tsx`, Shift History and Dashboard.
4. **Docs**: ROLE_ACCESS, SRS, DATA_MODEL, DESIGN, CHANGELOG.

Review focus: same reference used again after a delete; reading and dip carry-over after a delete; lubricant stock corrected after the deleted delivery; a request for a shift that is no longer the latest; a manager with no open shift reaching Shift History.
