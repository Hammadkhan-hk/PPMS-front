# Order planning

Asked for by the product owner on 2026-12-28 with the workbook DBR 30-Aug-26 (sheet Order Planning): one table per product, with the dips of all its tanks added together, using the sheet's formulas.

## What it does
See STOCK-03 in docs/SRS.md. Everything but the planned order comes from shifts, readings, dips and deliveries that are already in PPMS.

## Differences from the sheet, on purpose
- Average sales divides by the number of finished days. The sheet divides by the cell with the date, which Excel reads as about 46,000.
- An order no longer counts once the day has a dip, so an order that never came does not show as a loss.
- Testing litres also come off Remaining, because they leave the tank (decided 2026-12-26).
- An open day does not lower the average. A day without a dip shows a dash, not a loss of the whole tank.
- The HOBC table uses its own average. The sheet uses petrol's.

## Left out
The columns TL number, load received, TL shortage, decantation, safety, chanti, shift closing, dip book and depot. They are empty in the workbook, and vehicle and shortage are already in fuel receiving.

## Approaches
1. **Work it out from PPMS records and store only the order** (chosen): nothing is typed twice and it always agrees with the daily report.
2. A sheet to type in by hand: two versions of each dip and sale.
