# SuperAdmin and organization roles

## Intent
Add a top-level SuperAdmin to the PPMS demo so one platform owner can manage multiple organizations, create Portal Admin accounts for them, and access every existing PPMS function. Each Portal Admin manages their own organization and its sites, users, and operations. Operation Managers remain limited to their assigned site. The current `admin@ppms.demo` account stays a Portal Admin.

## Approaches
1. Add role labels and account screens to the existing single-workspace browser data. This is the smallest change, but cannot represent independent organizations and does not meet the agreed scope.
2. Simulate multiple organizations and role-scoped access in the existing browser-local app. This meets the requested demo workflow and avoids an unapproved storage migration, but all data and checks remain editable in the browser and are not security boundaries. **Selected.**
3. Implement Supabase Auth, relational multi-tenant tables, server-side authorization, and RLS before building the role workflow. This is the production destination, but is a separate backend migration and not the chosen scope for this change.

## Roles and responsibilities
- **SuperAdmin:** platform-wide access to all PPMS functions and organizations. Organization and Portal Admin management is global. For dashboards and operational work, selects one organization context at a time; this avoids ambiguous cross-organization writes. Can create, edit, and deactivate organizations and Portal Admin accounts; can add/manage organization sites and their managers. Cannot create another SuperAdmin through the ordinary demo UI; one seeded demo SuperAdmin is the bootstrap owner.
- **Portal Admin:** full PPMS access within their organization, including site settings and user management. Can add/manage sites and create/manage Operation Manager accounts assigned to a site in that organization. Cannot read or alter another organization's data.
- **Operation Manager:** existing manager pages and workflows, scoped to their assigned site and subject to existing open-shift rules. Cannot manage organizations or users.

The `admin@ppms.demo` account remains a Portal Admin in the existing organization. Add a separate clearly demo-only SuperAdmin login; use the existing demo password convention (`demo123`) and label the credentials as demo credentials in the UI.

## Data and migration
- Add an organizations collection and stable organization IDs.
- Associate each site and all site-owned operational records with an organization. Existing `hascol10` and its data belong to a seeded organization; do not reset or discard any existing browser records or historical rates.
- Represent all signed-in identities consistently with role and organization scope; managers additionally carry their assigned site. Existing profile details and manager credentials must be preserved through an additive, idempotent localStorage migration.
- Deactivate rather than hard-delete organizations or accounts when history refers to them.
- This is a local demo model only. It must not be described as authorization: users can inspect or alter localStorage, and there is no server enforcement or RLS.

## Goals
- Support a SuperAdmin login and central organization/account management.
- Allow the SuperAdmin to create Portal Admins per organization and Portal Admins to create site-scoped managers.
- Keep every existing PPMS workflow available to SuperAdmin; preserve Portal Admin capabilities within the selected organization.
- Preserve manager site filtering, page restrictions, and shift behavior.
- Migrate current demo records without loss and retain the existing Portal Admin login.

## Non-goals
- Supabase sign-in, database persistence, PostgreSQL schema/migrations, RLS, server-side authorization, or production-ready credential handling.
- Importing existing browser data into a hosted database.
- Changing operational calculations, accounting rules, or manager page permissions.

## Constraints and implementation notes
- Existing state is one browser-local workspace with one `profile`, a `users` array for Operation Managers, and a hardcoded site list. Supporting multiple organizations requires replacing those assumptions, not merely adding a role string.
- Keep the existing localStorage key and use an additive migration; do not auto-reset user state.
- Keep managers scoped to one assigned site, consistent with current behavior.
- Update SRS requirements and acceptance criteria, DATA_MODEL entities/relationships, and CHANGELOG with the implementation.

## Acceptance criteria
1. The seeded SuperAdmin can sign in, manage organizations and Portal Admin accounts globally, and select one organization context for all dashboards and operational features.
2. SuperAdmin can create an organization and a Portal Admin for it; SuperAdmin or that Portal Admin can add a site, and the Portal Admin can create a manager assigned to that site's organization.
3. Portal Admin views and mutations are constrained to their organization in the demo; manager views and mutations remain constrained to their assigned site.
4. Managers cannot access user or organization management, and no Portal Admin can create a SuperAdmin.
5. The existing Portal Admin and manager logins, site, stored records, historical rates, and calculations survive the additive migration.
6. Tests cover each role's data/page scope and the migration's idempotence; existing PPMS tests continue to pass.
7. UI and documentation clearly state that these are demo-only client-side restrictions, not production authorization.
