# PPMS maintenance

Read docs/SRS.md and docs/DATA_MODEL.md before changing behavior or storage.
docs/ROLE_ACCESS.md is the source of truth for what each role can see and do. Read it before any change to roles, menus, forms or saving. Change it only when the product owner agrees, and keep src/lib/api/permissions.ts matching it.
For each feature change, update its requirement, acceptance criteria, affected entities/relationships and docs/CHANGELOG.md in the same commit. Clearly separate implemented behavior from future proposals. Ask the product owner about ambiguous business calculations before implementing them.
Preserve existing localStorage records and historical rates; no automatic resets. Keep managers scoped to assigned sites. Document that client-only restrictions are not production authorization. Do not introduce Supabase without a separate migration task.

Typography: read docs/UI_UX_AUDIT.md and src/typography.css for all UI changes. Use the global semantic type tokens; do not add raw font-size rules to style.css or per-screen components. Body/table/input 16px, labels/controls 14px, metadata 13px at default settings. Maintain browser font scaling and reflow. UI UX Pro Max guidance was applied; source/provenance is recorded in the audit.
