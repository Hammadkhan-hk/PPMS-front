# Sales by product, FM and dip in MM

Approved by the product owner on 2026-12-24.

- **Why:** see each product's sale without adding up nozzles by hand, and keep the dip stick figure with the litres.
- **Dashboard:** a Sales by product panel under the four cards, for the chosen dates. The lines add up to the total. (First built inside the Sales card, changed at the owner's request.)
- **Meter readings:** a table per fuel below the nozzles, shown once a reading is taken. FM is the total of the fuels (petrol, diesel and HOBC), for the current shift. No lubricants.
- **Tank dip:** required Dip (MM), stored in `shift_tank_dips.dip_mm`. Green gain, red loss.
- **Approaches:** lines come from the products themselves, using their own names. Fixed "Petrol / Diesel / HOBC" columns were rejected, because HOBC is saved as a kind of petrol and product names are the station's choice.
- **Not included:** working out litres from MM, which needs a chart for each tank.
