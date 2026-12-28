import { jsPDF } from 'jspdf';
import autoTable, { type CellInput, type RowInput } from 'jspdf-autotable';
import { money, number, type Row } from './api/model';
import { inEnglish } from './i18n';
import { cashLines } from './api/cash';
import type { DailyReport } from './api/stockReport';
import { drawNames, loadNameFont } from './pdfNames';
import { formatDate, formatTime, plural } from './utils';

// The light theme's colours, since the PDF is a white page.
const ink = '#142C30', muted = '#506461', line = '#d5e0dc', tint = '#e8f0ec', petrol = '#006C5C', gain = '#326442', loss = '#a13f35';
const edge = 14, width = 210 - edge * 2, bottom = 297 - 16;
/** Where tables start on the pages after the first, below the heading. */
const pageTop = 43;
const font = 'OpenSans';
/** How open the tables are: 1 is the easiest to read, less puts more on a page. */
const spaces = [1, 0.8, 0.62, 0.45];
const sizeAt = (space: number) => (space === 1 ? 9.5 : space > 0.7 ? 9 : space > 0.5 ? 8.5 : 8), padAt = (space: number) => 2.1 * space;
const rowAt = (space: number) => sizeAt(space) * 0.41 + padAt(space) * 2;

/** jsPDF wants the font as text. */
async function fontText(file: string) {
  const answer = await fetch('/brand/fonts/' + file);
  if (!answer.ok) throw Error('Font not loaded: ' + file);
  return [...new Uint8Array(await answer.arrayBuffer())].map((byte) => String.fromCharCode(byte)).join('');
}

async function logo() {
  const image = new Image();
  image.src = '/brand/PPMS-petrol.svg';
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 852;
  canvas.height = 256;
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

const signed = (litres: number | null) => (litres == null ? 'No dip' : (litres > 0 ? '+' : '') + number(litres));
const tone = (litres: number | null) => (!litres ? ink : litres > 0 ? gain : loss);
const right = (content: string, more: object = {}): CellInput => ({ content, styles: { halign: 'right', ...more } });

export async function buildDailyReport(report: DailyReport) {
  const [regular, bold, mark] = await Promise.all([fontText('OpenSans-Regular.ttf'), fontText('OpenSans-Semibold.ttf'), logo(), loadNameFont(JSON.stringify(report))]);
  return inEnglish(() => {
    // The money belongs on the first page, so the rows move closer together when they have to.
    for (const space of spaces) {
      const { doc, onePage } = draw(report, regular, bold, mark, space);
      if (onePage) return doc;
    }
    return draw(report, regular, bold, mark, 1).doc;
  });
}

function draw(report: DailyReport, regular: string, bold: string, mark: string, space: number) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  for (const [file, data, style] of [['r.ttf', regular, 'normal'], ['b.ttf', bold, 'bold']]) {
    doc.addFileToVFS(file, data);
    doc.addFont(file, font, style);
  }
  drawNames(doc);
  doc.setProperties({ title: `Daily report, ${report.site}, ${formatDate(report.date)}`, creator: 'PPMS' });
  const write = (text: string | string[], x: number, y: number, size: number, color = ink, style = 'normal', align: 'left' | 'right' = 'left') => {
    doc.setFont(font, style).setFontSize(size).setTextColor(color).text(text, x, y, { align });
  };

  /** On every page. */
  const heading = () => {
    doc.addImage(mark, 'PNG', edge - 2, 11, 36.6, 11, 'logo');
    write('Daily report', 210 - edge, 19, 17, ink, 'bold', 'right');
    doc.setDrawColor(petrol).setLineWidth(0.6).line(edge, 26, 210 - edge, 26);
  };
  heading();
  const siteLines: string[] = doc.setFont(font, 'bold').setFontSize(15).splitTextToSize(report.site, width);
  write(siteLines, edge, 35.5, 15, ink, 'bold');
  let y = 35.5 + (siteLines.length - 1) * 6.5 + 7.5;
  const times = report.shifts.map((s) => `${formatTime(s.start)} to ${s.end ? formatTime(s.end) : 'now'}`);
  const facts: [string, string][] = [['Date', formatDate(report.date)], ['Manager', report.managers], [report.shifts.length > 1 ? 'Shifts' : 'Shift', times.join(', ')], ['Status', report.open ? 'Open, figures can change' : 'Closed']];
  const deepest = Math.max(...facts.map(([label, value], i) => {
    const text: string[] = doc.setFont(font, 'normal').setFontSize(9.5).splitTextToSize(value, width / 4 - 4);
    write(label, edge + i * (width / 4), y, 8, muted);
    write(text, edge + i * (width / 4), y + 4.8, 9.5);
    return text.length;
  }));
  y += 4.8 + (deepest - 1) * 4 + 5;

  // Main figures
  const figures: [string, string][] = [['Income', money(report.total)], ['Expenses', money(report.expenses)], ['Credit parties', money(report.cash.credit)], ['Cash in hand', money(report.cash.inHand)], ['Fuel sold', number(report.volume) + ' L']];
  doc.setFillColor(tint).rect(edge, y, width, 18, 'F');
  const cell = width / figures.length;
  // One size for all of them, small enough for the longest.
  let figureSize = 12;
  while (figureSize > 6 && figures.some(([, value]) => doc.setFont(font, 'bold').setFontSize(figureSize).getTextWidth(value) > cell - 6)) figureSize -= 0.5;
  figures.forEach(([label, value], i) => {
    const x = edge + 3.5 + i * cell;
    if (i) doc.setDrawColor(line).setLineWidth(0.3).line(edge + i * cell, y + 3.5, edge + i * cell, y + 14.5);
    write(label, x, y + 6.6, 8, muted);
    write(value, x, y + 13.2, figureSize, ink, 'bold');
  });
  y += 18 + 5 + 5 * space;

  let size = sizeAt(space), pad = padAt(space), gap = 6 + 5 * space;
  const section = (title: string, need = 24) => {
    if (y + need > bottom) { doc.addPage(); y = pageTop; }
    write(title, edge, y, 12, petrol, 'bold');
    y += 2.8;
  };
  type Options = Parameters<typeof autoTable>[1];
  const table = (options: Options) => {
    autoTable(doc, {
      startY: y, margin: { left: edge, right: edge, top: pageTop - 2, bottom: 18 }, theme: 'plain', rowPageBreak: 'avoid',
      styles: { font, fontSize: size, textColor: ink, cellPadding: { top: pad, bottom: pad, left: 2.5, right: 2.5 }, lineColor: line, lineWidth: { bottom: 0.2 }, valign: 'middle', overflow: 'linebreak' },
      headStyles: { fontStyle: 'bold', textColor: ink, fontSize: size - 0.5, fillColor: tint }, footStyles: { fontStyle: 'bold', lineColor: ink, lineWidth: { top: 0.35, bottom: 0.35 } }, showFoot: 'lastPage',
      ...options,
    });
    y = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + gap;
  };
  const lines = (count: number) => 2.8 + (count + 1) * (size * 0.41 + pad * 2);
  // The widths after the first column, which takes the rest. Amounts have the same width, so they stand under each other.
  const wide = (...widths: number[]) => Object.fromEntries([width - widths.reduce((all, one) => all + one, 0), ...widths].map((cellWidth, i) => [i, { cellWidth }]));

  section('Sales by product', lines(report.salesLines.length + 1));
  table({
    columnStyles: wide(50, 42),
    head: [['Product', right('Quantity'), right('Amount')]],
    body: report.salesLines.map((sale): RowInput => [sale.name, right(sale.quantity), right(money(sale.amount))]),
    foot: [['Total sales', '', right(money(report.total))]],
  });

  section('Expenses', lines(Math.min(6, report.expenseRows.length + 1)));
  table({
    columnStyles: wide(48, 30, 42),
    head: [['Description', 'Type of expense', 'Reference', right('Amount')]],
    body: report.expenseRows.length ? report.expenseRows.map((e: Row): RowInput => [e.party || '—', e.category || 'Other', e.reference || '—', right(money(e.amount))]) : [[{ content: 'No expenses were recorded.', colSpan: 4, styles: { textColor: muted } }]],
    foot: report.expenseRows.length > 1 ? [['Total expenses', '', '', right(money(report.expenses))]] : undefined,
  });

  section('Credit parties', lines(Math.min(6, report.creditRows.length + 1)));
  table({
    columnStyles: wide(42, 28, 28, 42),
    head: [['Customer', 'Product', right('Quantity'), right('Rate'), right('Amount')]],
    body: report.creditRows.length ? report.creditRows.map((r: Row): RowInput => [r.customerName, r.productName, right(r.packs ? plural(r.packs, 'pack') : number(r.litres) + ' L'), right(money(r.rate)), right(money(r.amount))]) : [[{ content: 'Nobody bought on credit.', colSpan: 5, styles: { textColor: muted } }]],
    foot: report.creditRows.length > 1 ? [['Total on credit', '', '', '', right(money(report.cash.credit))]] : undefined,
  });

  const cash = cashLines(report.cash);
  section('Cash in hand', lines(cash.length));
  table({
    columnStyles: wide(42),
    body: cash.slice(0, -1).map((line): RowInput => [line.label, right(money(line.amount))]),
    foot: [['Cash in hand', right(money(report.cash.inHand))]], footStyles: { fontStyle: 'bold', fontSize: size + 1, fillColor: petrol, textColor: '#ffffff', lineWidth: 0 },
  });
  const onePage = doc.getNumberOfPages() === 1 && y - gap <= bottom;

  // The fuel has its own page: the readings, then the tanks, then room for the stamp and the signature.
  const { stock, totals } = report, signLine = bottom - 9, signRoom = 28;
  const readingRows = stock.reduce((rows, t) => rows + 1.2 + Math.max(1, t.meters.length), 2), stockLines = stock.length + 2;
  const fuelSpace = spaces.find((s) => pageTop + 5.6 + (readingRows + stockLines) * rowAt(s) + 6 + 5 * s + 10 <= signLine - signRoom) ?? 0.8;
  size = sizeAt(fuelSpace); pad = padAt(fuelSpace); gap = 6 + 5 * fuelSpace;
  doc.addPage();
  y = pageTop;
  section('Meter readings');
  table({
    columnStyles: wide(26, 26, 20, 24, 25, 35),
    head: [['Nozzle', right('Opening'), right('Closing'), right('Testing'), right('Sold (L)'), right('Rate'), right('Amount')]],
    body: stock.flatMap((t): RowInput[] => [
      [{ content: `${t.name} (${t.productName})`, colSpan: 7, styles: { fontStyle: 'bold', textColor: petrol, cellPadding: { top: pad + 1, bottom: pad, left: 2.5, right: 2.5 } } }],
      ...(t.meters.length ? t.meters.map((m): RowInput => [m.name, right(number(m.opening)), right(number(m.closing)), right(number(m.testing)), right(number(m.net)), right(money(m.rate)), right(money(m.amount))]) : [[{ content: 'No readings yet.', colSpan: 7, styles: { textColor: muted } }]]),
    ]),
    foot: [['Total fuel', '', '', '', right(number(report.volume)), '', right(money(report.fuelSales))]],
  });

  section('Tank stock in litres', Math.min(bottom - pageTop, lines(stock.length + 1)));
  table({
    columnStyles: wide(20, 23, 21, 23, 24, 23, 20),
    head: [['Tank', 'Product', right('Opening'), right('Received'), right('Sold and testing'), right('Closing'), right('Gain or loss'), right('% of sales')]],
    body: stock.map((t): RowInput => [{ content: t.name, styles: { fontStyle: 'bold' } }, t.productName, right(number(t.opening)), right(number(t.received)), right(number(t.sold)), right(number(t.closing) + (t.measured ? '' : ' *')),
      right(signed(t.variance), { textColor: tone(t.variance), fontStyle: 'bold' }), right(t.percent == null ? '—' : (t.percent > 0 ? '+' : '') + t.percent.toFixed(2) + '%')]),
    foot: stock.length > 1 ? [['All tanks', '', right(number(totals.opening)), right(number(totals.received)), right(number(totals.sold)), right(number(totals.closing)), right(signed(totals.variance), { textColor: tone(totals.variance) }), '']] : undefined,
  });
  if (stock.some((t) => !t.measured)) {
    write('* Expected stock. This tank has no dip yet.', edge, y - gap + 4.8, 8, muted);
    y += 5;
  }

  // At the bottom of the last page: two lines, with empty room above them for the stamp and the signature.
  const signWidth = 56;
  if (y - gap > signLine - signRoom) doc.addPage();
  doc.setDrawColor(muted).setLineWidth(0.25).line(edge, signLine, edge + signWidth, signLine).line(210 - edge - signWidth, signLine, 210 - edge, signLine);
  write('Site stamp', edge, signLine + 5, 9, muted);
  write('Site manager signature', 210 - edge, signLine + 5, 9, muted, 'normal', 'right');

  const pages = doc.getNumberOfPages(), made = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' });
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    if (i > 1) {
      heading();
      write(doc.splitTextToSize(report.site, 120)[0], edge, 33, 10, ink, 'bold');
      write(formatDate(report.date), 210 - edge, 33, 10, muted, 'normal', 'right');
    }
    write(`${report.site}, ${formatDate(report.date)}. Made with PPMS on ${made}.`, edge, 288, 7.5, muted);
    write(`Page ${i} of ${pages}`, 210 - edge, 288, 7.5, muted, 'normal', 'right');
  }
  return { doc, onePage };
}

export async function saveDailyReport(report: DailyReport) {
  const url = URL.createObjectURL((await buildDailyReport(report)).output('blob'));
  const link = document.createElement('a');
  link.href = url;
  link.download = `PPMS daily report ${report.site} ${report.date}.pdf`.replace(/[\\/:*?"<>|]/g, '-');
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
