# Price at shift opening, and deleting a shift

Approved by the product owner on 2026-12-26 (Pakistan time).

- **Why:** prices change almost daily, and a shift opened by mistake or filled in wrongly could not be taken out.
- **Price:** the Open shift form asks whether the price changed. "No" keeps the old price and adds nothing to the history. "Yes" shows each fuel sold at the site with a new price. Only a price that differs is saved, for that site only, and the whole shift sells at it. History shows the old and new price, who and when. Changes during a shift still use Change price.
- **Delete:** Super Admin and Admin can delete the last shift a site opened, open or closed (the one before it does not become deletable after that), with an optional reason. Everything entered in it stops counting: readings, dips, sales, expenses, payments, deliveries. A price changed when it opened stays.
- **Soft delete only:** nothing is removed from the database. The Super Admin still sees deleted shifts, with their figures, in Shift History. Everyone else no longer sees them. Admins see the deletion in Change History.
- **Request:** a Site Manager can only ask, with an optional reason. Admins see waiting requests in the alerts, on the Dashboard and in Shift History (the Super Admin in Shift History only), and delete or decline. The manager sees the answer there too, for three days.
- **Approaches for "latest shift only":** (1) latest only, chosen: each shift starts from the meters and stock before it, and reopening follows the same rule. (2) Any shift, rejected: meters would show a gap and some balances could go below zero.
- **Approaches for hiding:** (1) entries get the status `deleted`, chosen: every balance and unique reference already counts `posted` entries only. (2) Checking the shift in every sum, rejected: one forgotten place would give a wrong balance.
- **Late and missed shifts** (agreed 2026-12-26): warn, and guide the missed days. A manager opens days in order. Entries count for the shift's day, with a message saying so, and keep their real created and updated times.
  Approaches: (1) warn and guide, chosen. (2) Also block entries on a late shift, rejected by the product owner. (3) Closing by itself, impossible without readings.
- **Not included:** bringing a deleted shift back, emails about requests.
