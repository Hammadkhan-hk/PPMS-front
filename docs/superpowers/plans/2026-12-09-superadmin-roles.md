# SuperAdmin and organization roles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a demo-only multi-organization hierarchy with SuperAdmin, Portal Admin, and site-scoped Operation Manager access while preserving current browser data.

**Architecture:** Keep localStorage as the demo source of truth. Add pure role/migration helpers in `src/roles.ts`, invoke the additive migration from `src/model.ts`, and route role-scoped reads/writes through the ViewModel. Extend the main App Router client screen for sign-in, organization context, and organization/user/site management; derive site choices from current organization data instead of a fixed list. This does not add production security.

**Tech Stack:** Next.js 15, React 19, TypeScript, localStorage, Node test scripts bundled with esbuild.

**Spec:** `docs/superpowers/specs/2026-12-09-superadmin-roles-design.md`

## Global Constraints

- Preserve the `ppms-hascol10-v1` localStorage key and all saved records and historical rates.
- Keep the existing `admin@ppms.demo` account as Portal Admin and retain its demo login.
- Seed a separate demo SuperAdmin; ordinary UI must not create SuperAdmin accounts.
- SuperAdmin organization/account administration is global; dashboard and operational work uses one selected organization at a time.
- Portal Admin access is organization-scoped; Operation Manager access remains assigned-site scoped with existing page and open-shift limits.
- All restrictions are demo-only client-side checks, not production authorization.
- Keep current PPMS calculation contracts and shared typography tokens.
- Update SRS acceptance criteria, data-model entities/relationships, and CHANGELOG with the feature.

## Review Focus

- A saved single-organization workspace migrates exactly once without losing nested or historical records; test an existing profile, manager, site, rates, shifts, and transactions.
- A record with a missing or unknown organization ID is never silently exposed to a different Portal Admin; test legacy site-derived ownership and orphan records.
- A SuperAdmin changing selected organization cannot accidentally edit records from the prior context; test organization switching and scoped merge behavior.
- Site creation for one organization cannot appear in another organization's selectors or manager assignments; test dynamic site lists.
- Inactive users and organizations cannot be used to sign in or perform writes; test status handling.

---

### Task 1: Organization migration and role-scoped workspace helpers

**Files:**
- Create: `src/roles.ts`
- Modify: `src/model.ts`
- Test: `tests/roles.mjs`
- Modify: `package.json` and `package-lock.json` only if adding `tests/roles.mjs` to the existing `npm test` command

**Interfaces:**
- `migrateOrganizations(workspace: Row): Row` adds the seeded organization, organization IDs, role defaults, and a separate demo SuperAdmin idempotently.
- `organizationView(workspace: Row, organizationId: string, user: Row): Row` returns the selected organization's business data and only the account data allowed by the caller; SuperAdmin retains global organization/account administration data.
- `mergeOrganizationView(current: Row, next: Row, organizationId: string, globalAdmin: boolean): Row` merges a scoped save without replacing other organizations' operational arrays.

- [ ] **Step 1: Write failing tests** for migration idempotence/data preservation, role-scoped organization views, and scoped merge isolation.
- [ ] **Step 2: Run `node tests/roles.mjs`** and confirm failures are behavioral assertions for missing helpers, not bundling or fixture errors.
- [ ] **Step 3: Implement the three helpers** and call `migrateOrganizations` for both newly seeded and existing saved workspaces in `src/model.ts`; keep the current localStorage key.
- [ ] **Step 4: Run `node tests/roles.mjs`** and confirm migration, scope, and merge tests pass.

### Task 2: Role-aware session and save flow

**Files:**
- Modify: `src/viewmodels/usePPMSViewModel.ts`
- Modify: `src/roles.ts`
- Test: `tests/roles.mjs`

**Interfaces:**
- Resolve the current session ID to a normalized account containing `id`, `role`, `organizationId`, and optional assigned `site`; map the legacy `admin` session to the existing Portal Admin.
- Save Portal Admin changes through `mergeOrganizationView`; save Operation Manager changes through existing `mergeManager`; save SuperAdmin global organization/account changes without dropping other organizations' operational records.

- [ ] **Step 1: Add failing tests** for resolving the legacy Portal Admin, seeded SuperAdmin, organization Portal Admin, and manager sessions; assert each role's resulting workspace view.
- [ ] **Step 2: Run `node tests/roles.mjs`** and verify the missing role/session behavior fails.
- [ ] **Step 3: Implement normalized session resolution and role-aware save routing** in the ViewModel without changing the existing sessionStorage key.
- [ ] **Step 4: Run `node tests/roles.mjs`** and confirm all role session and save-scope tests pass.

### Task 3: Organization selector and management workflows

**Files:**
- Modify: `src/views/PPMSAppView.tsx`
- Modify: `src/Receiving.tsx`
- Modify: `src/ShiftSales.tsx`
- Modify: `src/Tanks.tsx`
- Modify: `src/model.ts`

**Interfaces:**
- SuperAdmin sees global Organization Management and User Management, and must select one organization for operational pages.
- Portal Admin sees only its organization and can manage its sites and Operation Managers.
- User form supports Portal Admin creation by SuperAdmin (with organization assignment) and Operation Manager creation by SuperAdmin/Portal Admin (with site assignment); it never offers SuperAdmin as an assignable role.
- Site selectors in the app, receiving, sales, and tank workflows receive options from the selected organization's `settings`, not the hardcoded seed list.

- [ ] **Step 1: Add an organization-switching/login acceptance test** through testable role helpers, proving the selected organization changes the operational view but not global SuperAdmin administration data.
- [ ] **Step 2: Run the focused role test** and confirm the expected role/context behavior is not present.
- [ ] **Step 3: Implement seeded SuperAdmin login, role-aware navigation, selected-organization context, organization CRUD/status, site creation, and role-specific User Management forms.** New sites and records must carry the selected `organizationId`.
- [ ] **Step 4: Pass dynamic site options to `Receiving`, `ShiftSales`, and `Tanks`; retain the original seeded site as the migration default.**
- [ ] **Step 5: Run the focused role test and `npx tsc --noEmit`**; confirm user creation, org switching, and component prop types pass.

### Task 4: Requirements, data mapping, and regression verification

**Files:**
- Modify: `docs/SRS.md`
- Modify: `docs/DATA_MODEL.md`
- Modify: `docs/CHANGELOG.md`
- Modify: `tests/roles.mjs` and `package.json` as needed

- [ ] **Step 1: Add remaining acceptance cases** for inactive org/user rejection, site-selector isolation, and legacy migration with nested and historical records; verify each fails before its owning fix or is covered by Task 1/3 tests.
- [ ] **Step 2: Update docs** to mark implemented demo behavior separately from future Supabase Auth, relational persistence, RLS, and server-side authorization.
- [ ] **Step 3: Run `npm test`, `npx tsc --noEmit`, and `npm run build`.** Expected: all existing and new tests pass, type checking succeeds, and Next.js production build completes.
- [ ] **Step 4: Confirm the diff contains no reset of browser storage or unrelated formatting churn.**
