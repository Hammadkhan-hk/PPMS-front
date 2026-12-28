# Expense, Income and cash in hand

Approved by the product owner on 2026-12-28 (Pakistan time) in the project thread: "Build it, add cash payments".

**Why:** an expense came off twice, once from the shift's cash and once from the chosen account. The owner wants cash in hand to match the drawer at the end of the day.

## What it does
- **Expense** replaces Cash and Credit Sales. An expense comes off the sale only and has no account. It has a type: Office, Maintenance, Bank transfer, JazzCash, Easypaisa, Fuel card, Credit card, QR code, Other.
- The page shows sales by product (testing is already out), a table of expenses, a table of credit parties, and cash in hand. The litres split (credit, card, own use) is gone.
- **Credit parties:** customer, product and price, litres or packs. The amount is worked out. Fuel is taken from a meter reading of the open shift that has enough litres left at that price. Lubricants are saved as a credit lubricant sale.
- **Income**, below Expense: customers with what they bought and paid this month and what they still owe. Opening one shows the month by day and product, subtotals and what is still to pay. An amount received can be dated to any day up to today.
- **Dashboard:** Income is the total sale. Cash in hand = income - expenses - credit parties + cash received from customers.
- A Site Manager cannot be added to an organization that has no active Admin.

## Builder's calls
- A payment counts on the day it was received, also when that day's shift is closed. It is saved through the open shift. It still goes into an account, and only a Cash account raises cash in hand.
- Rent not received in cash and lubricants paid into a bank account are taken off cash in hand, on a line that only shows when there are any.
- Old expenses that name an account keep it on record but no longer change its balance.
- The saved litre splits stay in the database unused, and no longer stop a shift from closing.

## Approaches
1. **Use the records PPMS already has** (chosen): expenses, credit sales and payments stay in their tables, so reports, voids, history and shift deletion keep working.
2. New tables for expenses and credit parties: every report and rule would need a second path.
3. A hidden "expense" account per site: keeps the double cut out of sight instead of removing it.

## Not included
Expenses do not raise a bank balance, also not a bank transfer. Money entering an account is recorded under Transactions.
