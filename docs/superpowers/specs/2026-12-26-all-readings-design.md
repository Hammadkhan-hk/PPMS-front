# Enter all meter readings at once

**Why:** a manager with many nozzles opens the same small form again and again at closing time. Asked for by the product owner on 2026-12-26: a full screen for all readings, by choice, saved at the end, and discarded only after a confirmation.

**Approaches:** (1) One sheet with every nozzle: fast, and wrong figures stand out. Chosen by the product owner. (2) One nozzle at a time with a summary: easier on a phone, slower with many nozzles.

**Design**
- "Enter all readings" on Nozzle & Meter Readings, when a shift is open and the site has two or more active nozzles. "Record reading" for one nozzle stays.
- Nozzles are grouped by fuel. The opening meter stands right above the closing box in the same digits, so the two compare at a glance. Litres and sales update while typing.
- Enter or the arrows go to the next nozzle. Tab goes to its testing litres.
- Empty nozzles are allowed and not saved. Readings already saved are filled in and can be corrected.
- The database saves all of them in one step (`Readings`), with the same rules as one reading. If one is refused, none is saved and the message names the nozzle.
- Discard, the X, Escape and closing the browser tab ask first when something was typed.
- The screen keeps to the shift it was opened for. If that shift was closed meanwhile, nothing is saved.
