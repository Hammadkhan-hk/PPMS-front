# Settings page, Urdu and Sindhi: plan

Spec: docs/superpowers/specs/2026-12-26-settings-languages-design.md

1. `src/lib/i18n/index.ts`: `t(text, ...values)`, `tx(text, ...nodes)`, `ltr`, `inEnglish`, `useLanguage`, `loadLanguage`. The English text is the key; `{0}` marks a value. A missing translation shows English.
2. Wrap every text in `src/components`. Shared parts (tables, headings, stats, tabs, drawers, badges) translate their own labels.
3. Dates get the language's month names. Numbers keep their digits and a minus stays in front. PDF and exports run inside `inEnglish`.
4. `src/lib/i18n/ur.ts` and `sd.ts`, loaded only when chosen. `tests/languages.mjs` fails when a text has no translation or a value is missing in one.
5. Right to left: logical CSS properties, `src/rtl.css`, mirrored arrows, dropdown and tab movement.
6. `SettingsPage.tsx`, language choice on the sign-in page, "Same as device".
7. Check every page as each role in three languages, light and dark, desktop and phone; then docs and the test copy.

Most likely to go wrong: a customer or tank named like a menu word gets translated; phone numbers and minus signs flip; an English error from the database; a PDF made while the app is in Urdu; a saved language whose file cannot be loaded.
