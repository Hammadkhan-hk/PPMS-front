# PPMS maintenance

Read docs/SRS.md and docs/DATA_MODEL.md before changing behavior or storage.
For each feature change, update its requirement, acceptance criteria, affected entities/relationships and docs/CHANGELOG.md in the same commit. Clearly separate implemented behavior from future proposals. Ask the product owner about ambiguous business calculations before implementing them.
Preserve existing localStorage records and historical rates; no automatic resets. Keep managers scoped to assigned sites. Document that client-only restrictions are not production authorization. Do not introduce Supabase without a separate migration task.
