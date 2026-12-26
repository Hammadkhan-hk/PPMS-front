# PPMS typography audit and standard

Reviewed 2026-12-04 against UI UX Pro Max:
https://github.com/nextlevelbuilder/ui-ux-pro-max-skill
Upstream revision eceaaca451febd5d6928f7edde90809ad20d7831.
Read SKILL.md and queried ux-guidelines.csv for readable font size/hierarchy. Applied the relevant readable-body and modular-scale guidance, keeping existing PPMS branding. This records project use, not a personal skill installation.

## Findings
- Root text was 13px; navigation token 11px. Many supporting labels were 7–11px.
- Older tables used 10–11px while the new dashboard report used 16px.
- Repeated screen and media-query overrides changed headings independently.
- Cash/credit table text depended on the navigation size, linking unrelated UI roles.
- Chart SVG ticks and tooltip objects had independent numeric font sizes.
- Fixed space and nowrap rules risk clipping once text becomes readable.

## Implemented standard
src/typography.css is the single source of truth and loads after structural/theme CSS.

| Role | Token | Default size |
| --- | --- | --- |
| Body, table values, form input | --text-body | 1rem / 16px |
| Labels, buttons, navigation, table headings | --text-label | .875rem / 14px |
| Secondary text, badges, chart ticks | --text-meta | .8125rem / 13px |
| Small heading | --text-heading-small | 1.125rem / 18px |
| Card/section heading | --text-heading | 1.25rem / 20px |
| Drawer title | --text-drawer | 1.5rem / 24px |
| Page title and key metrics | --text-title, --text-metric | 2rem / 32px; 28px on small screens |

Root uses 100% so browser default font preferences are respected. Body line height 1.5. Existing Open Sans/Segoe UI stack and light/dark palette remain. No independent page typography sizes permitted. New table/control variants inherit their role token. Chart text references tokens instead of raw pixel values. Headers and toolbars wrap; table scrolling remains available.

## Urdu and Sindhi
`src/rtl.css` adds the Naskh font and raises the body, label and secondary tokens to 17, 16 and 15px, because Naskh letters look smaller. Write start and end in CSS (`margin-inline-start`, `inset-inline-end`, `text-align: start`), never left and right, and use `var(--way)` for movement to the side.

## Verification and remaining limits
Production build and static typography checks validate token use and absence of legacy fixed-size declarations. Existing date/calculation code is untouched. Live visual, 200% zoom, focus order and all-screen responsive checks are not verified in this pass; browser access was previously blocked by approval usage limits. This is a source audit, not a claim of full accessibility conformance. Further UX work (drawer focus trapping, full keyboard audit, complete control target sizes) should be separately inspected before claiming compliance.
