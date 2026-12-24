# Site Manager price changes

Approach chosen by the product owner on 2026-12-24.

- **Why:** prices can change every day, and only admins could change them.
- **What:** a Site Manager changes fuel and lubricant prices at their own site. Admins change one site or all sites. Operation Manager is called Site Manager on screen.
- **Approaches:** (1) a price per site, chosen: a manager needs nothing from other sites. (2) One shared price that managers may also change, rejected: it would change other sites' prices and need their meter readings.
- **How:** `site_prices` holds only the prices that differ from `products.price`. The database, not the form, decides a manager's site.
- **Not included:** adding or editing products as a manager, prices set ahead for a later date, renaming the stored role `operation_manager`.
