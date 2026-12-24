# Daily report and tank stock

Requested by the product owner on 2026-12-25, with a sample report from Pump360.

- **Why:** see the full stock and money summary for a day in PPMS, check it, then keep it as a PDF.
- **Page:** the Daily Report page is the preview. The PDF is built from the same figures.
- **Approaches:** (1) build the PDF in the browser from the figures, chosen: small file, sharp text, no server. (2) The browser's print window, rejected: it is not a direct download and looks different on each computer. (3) A picture of the page, as in the sample, rejected: that file was 145 MB and its text cannot be searched.
- **Different from the sample:** testing litres are not counted as sold, as agreed for PPMS. Critical and Warning labels are left out until the owner sets the limits. Gain and loss are shown instead.
