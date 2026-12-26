# PPMS maintenance

Read docs/SRS.md and docs/DATA_MODEL.md before changing behavior or storage.
docs/ROLE_ACCESS.md is the source of truth for what each role can see and do. Read it before any change to roles, menus, forms or saving. Change it only when the product owner agrees, and keep src/lib/api/permissions.ts matching it.
For each feature change, update its requirement, acceptance criteria, affected entities/relationships and docs/CHANGELOG.md in the same commit. Clearly separate implemented behavior from future proposals. Ask the product owner about ambiguous business calculations before implementing them.
Records live in Supabase. Read docs/database/DESIGN.md before changing saving, reading or sign-in.
- Every write goes through `save()` and every screen reads from `workspace()`. The rules are in `supabase/migrations`. Never add direct table writes for signed-in users.
- Change the database only with a new migration file. Never edit one that is already applied.
- Keep historical rates, and never round amounts.
- The Supabase secret key is used only inside `supabase/functions`. Never put it in the app, the repository or a NEXT_PUBLIC variable.
- Never save a real password, or its hash, in a file.

Languages: every text a person can see goes through `t('English text')` from `src/lib/i18n`, with its Urdu in `ur.ts` and Sindhi in `sd.ts`. Database messages need theirs too, with {0} where the value goes. Labels given to shared parts (DataTable headers, PageHeading, Drawer, Tabs, Badge, Select) are translated inside them. Stored values and exports stay English. `npm test` fails on a missing translation. Use start and end in CSS, never left and right.

Typography: read docs/UI_UX_AUDIT.md and src/typography.css for all UI changes. Use the global semantic type tokens; do not add raw font-size rules to style.css or per-screen components. Body/table/input 16px, labels/controls 14px, metadata 13px at default settings. Maintain browser font scaling and reflow. UI UX Pro Max guidance was applied; source/provenance is recorded in the audit.
