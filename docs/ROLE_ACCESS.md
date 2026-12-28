# PPMS role access

This file is the source of truth for what each role can see and do. If the app and this file disagree, the app is wrong. Agreed by the product owner on 22 December 2026, with Admin control of managers' passwords and status added the same day, price changes by Site Managers on 24 December 2026, and deleting shifts on 26 December 2026.

To change a role, edit the table here first, then `src/lib/api/permissions.ts`, then record it in `docs/CHANGELOG.md`.

| Feature | Super Admin | Admin | Site Manager |
| --- | --- | --- | --- |
| Works in | All organizations, by switching | Own organization, all its sites | Own site only |
| Organizations | Full | None | None |
| Users | Full | View, edit own profile, set a manager's password, turn a manager off or on | Edit own profile |
| Sites and site settings | Full | View | None |
| Products | Full | Full | View |
| Prices | Full, one site or all | Full, one site or all | Change, own site |
| Tanks and nozzles setup | Full | Full | Full, own site |
| Move a nozzle that already has a reading in the open shift | Yes | Yes | No, asks an admin or closes the shift |
| Meter readings (one by one or all at once) and tank dips | Full | Full | Add and edit while the shift is open |
| Order planning: sales and stock by day, planned orders | Full | Full | Own site |
| Open and close shift, with a new price if it changed | Any day from the last shift to today | Any day from the last shift to today | Own site, days in order |
| Delete the last shift a site opened | Yes | Yes | Ask an admin |
| See deleted shifts | Yes | Only the line in Change History | No |
| Reopen a shift, void entries | Full | Yes, with a reason | No |
| Cash, credit and lubricant sales | Full | Full | Add |
| Fuel and lubricant receiving | Full | Full | Full, own site |
| Expense page: expenses and credit parties | Full | Full | Add, while the shift is open |
| Income page: customer ledger and amounts received | Full | Full | View own site, add amounts received |
| Transactions | Full | Full | Add expenses, credit sales and customer payments |
| Customers | Full | Full | View, add credit sales and payments |
| Accounts and balances | Full | Full | View own site |
| Non-fuel income | Full | Full | Add entries |
| Dashboard and reports | All organizations | Own organization | Own site |
| Change history | All organizations | Own organization | None |
| Settings: own profile and password, language, appearance, privacy policy, terms and conditions | Yes | Yes | Yes |

"Admin" is called Portal Admin on screen and in the code. "Site Manager" was called Operation Manager until 24 December 2026; the database and the code still store the old name (`operation_manager`, 'Operation Manager').

## Rules that apply to every role

- "Full" means add, edit and turn off. Posted entries are voided and stay on record. A deleted shift stays on record too, with everything in it, but counts nowhere.
- Only a tank with no nozzle and no past records can be deleted. Every other tank, and every nozzle, can be turned off, so old reports stay correct.
- A new user chooses their own password from a welcome email. Only the Super Admin can send it, and only until the person has signed in.
- Everyone changes their own password from Settings. The Super Admin can set a password for anyone else. An Admin can do it only for Site Managers in their own organization, and cannot add users or change their name, email, role or site.
- An inactive user cannot sign in. Neither can anyone in an inactive organization.

## How the limits are enforced

Supabase checks who is signed in, and the database applies these rules to every read and every save (since 22 December 2026). Going around the app, for example with browser developer tools, does not get past them. The checks in `src/lib/api/permissions.ts` only decide what the screens show, so keep them matching the `access` and `saving` migrations.

Anyone who can open the Supabase project itself can see and change everything, so keep that access to a few people.
- A Site Manager can only be added to an organization that already has an active Admin. The form and the database both refuse it otherwise (27 December 2026).
