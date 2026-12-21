# PPMS role access

This file is the source of truth for what each role can see and do. If the app and this file disagree, the app is wrong. Agreed by the product owner on 22 December 2026, with Admin control of managers' passwords and status added the same day.

To change a role, edit the table here first, then `src/lib/api/permissions.ts`, then record it in `docs/CHANGELOG.md`.

| Feature | Super Admin | Admin | Operation Manager |
| --- | --- | --- | --- |
| Works in | All organizations, by switching | Own organization, all its sites | Own site only |
| Organizations | Full | None | None |
| Users | Full | View, edit own profile, set a manager's password, turn a manager off or on | Edit own profile |
| Sites and site settings | Full | View | None |
| Products and prices | Full | Full | View |
| Tanks and nozzles setup | Full | Full | Full, own site |
| Meter readings and tank dips | Full | Full | Add and edit while the shift is open |
| Open and close shift | Full | Full | Yes |
| Reopen a shift, void entries | Full | Yes, with a reason | No |
| Cash, credit and lubricant sales | Full | Full | Add |
| Fuel and lubricant receiving | Full | Full | Full, own site |
| Expenses and transactions | Full | Full | Add expenses |
| Customers | Full | Full | View, add credit sales and payments |
| Accounts and balances | Full | Full | View own site |
| Non-fuel income | Full | Full | Add entries |
| Dashboard and reports | All organizations | Own organization | Own site |
| Change history | All organizations | Own organization | None |

"Admin" is called Portal Admin on screen and in the code.

## Rules that apply to every role

- "Full" means add, edit and turn off. Posted entries are voided and stay on record.
- Only a tank with no nozzle and no past records can be deleted. Every other tank, and every nozzle, can be turned off, so old reports stay correct.
- Everyone changes their own password from My profile. The Super Admin can set a password for anyone else. An Admin can do it only for Operation Managers in their own organization, and cannot add users or change their name, email, role or site.
- An inactive user cannot sign in. Neither can anyone in an inactive organization.

## What these limits do not protect against

The app checks these rules when it shows a screen, when a form is submitted and again when data is saved. All three checks run in the browser, and the data is stored in that browser. Someone who knows how to use browser developer tools can get around them. Real protection needs server sign-in and a database with its own access rules, which is separate future work (see `docs/SRS.md`).
