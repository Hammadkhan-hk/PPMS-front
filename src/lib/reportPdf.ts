import { jsPDF } from 'jspdf';
import autoTable, { type CellInput, type RowInput } from 'jspdf-autotable';
import { money, number, type Row } from './api/model';
import { inEnglish } from './i18n';
import { paymentLines } from './api/operations';
import type { DailyReport } from './api/stockReport';
import { drawNames, loadNameFont } from './pdfNames';
import { formatDate, formatTime } from './utils';

// The light theme's colours, since the PDF is a white page.
const ink = '#142C30', muted = '#506461', line = '#d5e0dc', tint = '#e8f0ec', petrol = '#006C5C', gain = '#326442', loss = '#a13f35';
const edge = 14, width = 210 - edge * 2, bottom = 297 - 16;
const font = 'OpenSans';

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

const signed = (litres: number | null) => (litres == null ? 'Not measured' : (litres > 0 ? '+' : '') + number(litres));
const tone = (litres: number | null) => (!litres ? ink : litres > 0 ? gain : loss);
const right = (content: string, more: object = {}): CellInput => ({ content, styles: { halign: 'right', ...more } });

export async function buildDailyReport(report: DailyReport) {
  const [regular, bold, mark] = await Promise.all([fontText('OpenSans-Regular.ttf'), fontText('OpenSans-Semibold.ttf'), logo(), loadNameFont(JSON.stringify(report))]);
  return inEnglish(() => draw(report, regular, bold, mark));
}

function draw(report: DailyReport, regular: string, bold: string, mark: string) {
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

  // Heading
  doc.addImage(mark, 'PNG', edge - 2, 11, 36.6, 11);
  write('Daily report', 210 - edge, 19, 17, ink, 'bold', 'right');
  doc.setDrawColor(petrol).setLineWidth(0.6).line(edge, 26, 210 - edge, 26);
  const siteLines: string[] = doc.setFont(font, 'bold').setFontSize(13).splitTextToSize(report.site, 74);
  write(siteLines, edge, 34, 13, ink, 'bold');
  write(formatDate(report.date), edge, 34 + siteLines.length * 5.6, 10, muted);
  const times = report.shifts.map((s) => `${formatTime(s.start)} to ${s.end ? formatTime(s.end) : 'now'}`);
  const facts: [string, string][] = [['Manager', report.managers], [report.shifts.length > 1 ? 'Shifts' : 'Shift', times.join(', ')], ['Status', report.open ? 'Open, figures can change' : 'Closed']];
  let factLine = 34;
  for (const [label, value] of facts) {
    const text: string[] = doc.setFont(font, 'normal').setFontSize(9).splitTextToSize(value, 72);
    write(label, 104, factLine, 9, muted);
    write(text, 124, factLine, 9);
    factLine += text.length * 4.6 + 0.6;
  }
  let y = Math.max(factLine, 40 + siteLines.length * 5.6) + 3;

  // Main figures
  const figures: [string, string][] = [['Sales', money(report.total)], ['Expenses', money(report.expenses)], ['Sales less expenses', money(report.total - report.expenses)], ['Net cash after expenses', money(report.payment.cash.amount - report.expenses)], ['Fuel sold', number(report.volume) + ' L']];
  doc.setFillColor(tint).roundedRect(edge, y, width, 17, 1.6, 1.6, 'F');
  figures.forEach(([label, value], i) => {
    const x = edge + 4 + i * (width / figures.length), room = width / figures.length - 6;
    write(label, x, y + 6, 8, muted);
    let size = 11.5;
    while (size > 6 && doc.setFont(font, 'bold').setFontSize(size).getTextWidth(value) > room) size -= 0.5;
    write(value, x, y + 12.5, size, ink, 'bold');
  });
  y += 25;

  const section = (title: string, need = 24) => {
    if (y + need > bottom) { doc.addPage(); y = 18; }
    write(title, edge, y, 11.5, ink, 'bold');
    y += 2.5;
  };
  type Options = Parameters<typeof autoTable>[1];
  const table = (options: Options) => {
    autoTable(doc, {
      startY: y, margin: { left: edge, right: edge, top: 18, bottom: 18 }, theme: 'plain', rowPageBreak: 'avoid',
      styles: { font, fontSize: 8.5, textColor: ink, cellPadding: { top: 1.7, bottom: 1.7, left: 2, right: 2 }, lineColor: line, lineWidth: { bottom: 0.2 }, valign: 'middle', overflow: 'linebreak' },
      headStyles: { fontStyle: 'bold', textColor: muted, fontSize: 8, fillColor: tint }, footStyles: { fontStyle: 'bold', fillColor: tint }, showFoot: 'lastPage',
      ...options,
    });
    y = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
  };

  const { stock, totals } = report;
  section('Tank stock in litres');
  table({
    head: [['Tank', 'Product', right('Opening'), right('Received'), right('Sold and testing'), right('Closing'), right('Gain or loss'), right('% of sales')]],
    body: stock.map((t): RowInput => [{ content: t.name, styles: { fontStyle: 'bold' } }, t.productName, right(number(t.opening)), right(number(t.received)), right(number(t.sold)), right(number(t.closing) + (t.measured ? '' : ' *')),
      right(signed(t.variance), { textColor: tone(t.variance), fontStyle: 'bold' }), right(t.percent == null ? '—' : (t.percent > 0 ? '+' : '') + t.percent.toFixed(2) + '%')]),
    foot: stock.length > 1 ? [['All tanks', '', right(number(totals.opening)), right(number(totals.received)), right(number(totals.sold)), right(number(totals.closing)), right(signed(totals.variance), { textColor: tone(totals.variance) }), '']] : undefined,
  });
  if (stock.some((t) => !t.measured)) {
    write('* Expected stock. This tank has no dip yet.', edge, y - 5, 8, muted);
    y += 2;
  }

  section('Nozzle readings');
  table({
    head: [['Nozzle', right('Opening'), right('Closing'), right('Testing'), right('Sold (L)'), right('Rate'), right('Amount')]],
    body: stock.flatMap((t): RowInput[] => [
      [{ content: `${t.name} (${t.productName})`, colSpan: 7, styles: { fontStyle: 'bold', textColor: petrol, cellPadding: { top: 3, bottom: 1.4, left: 2, right: 2 } } }],
      ...(t.meters.length ? t.meters.map((m): RowInput => [m.name, right(number(m.opening)), right(number(m.closing)), right(number(m.testing)), right(number(m.net)), right(money(m.rate)), right(money(m.amount))]) : [[{ content: 'No readings yet.', colSpan: 7 }]]),
    ]),
    foot: [['Total fuel', '', '', '', right(number(report.volume)), '', right(money(report.fuelSales))]],
  });

  const lines = (count: number) => 18 + count * 6.6;
  section('Sales by product', lines(report.salesLines.length + 1));
  table({
    head: [['Product', right('Quantity'), right('Amount')]],
    body: report.salesLines.map((sale): RowInput => [sale.name, right(sale.quantity), right(money(sale.amount))]),
    foot: [['Total sales', '', right(money(report.total))]],
  });

  section('Expenses', lines(Math.min(6, report.expenseRows.length + 1)));
  table({
    head: [['Description', 'Paid from', 'Reference', right('Amount')]],
    body: report.expenseRows.length ? report.expenseRows.map((e: Row): RowInput => [e.party || 'Expense', e.accountName, e.reference || '—', right(money(e.amount))]) : [[{ content: 'No expenses were recorded.', colSpan: 4 }]],
    foot: report.expenseRows.length > 1 ? [['Total expenses', '', '', right(money(report.expenses))]] : undefined,
  });

  const { payment } = report;
  if (payment.metered.litres > 0) {
    const paid = paymentLines(payment);
    section('How fuel was paid for', lines(paid.length + 2));
    table({
      head: [['Paid by', right('Litres'), right('Amount')]],
      body: [...paid, { label: 'Less: expenses', litres: null, amount: report.expenses, sum: false }].map((line): RowInput => {
        const style = line.sum ? { fontStyle: 'bold', fillColor: tint } : {};
        return [{ content: line.label, styles: style as object }, right(line.litres == null ? '' : number(line.litres), style), right(money(line.amount), style)];
      }),
      foot: [['Net cash after expenses', '', right(money(payment.cash.amount - report.expenses))]],
    });
    if (payment.unsaved) {
      write('No sales breakdown was saved, so this fuel counts as cash.', edge, y - 5, 8, muted);
      y += 2;
    }
  }

  const flow = report.money;
  section('Cash and bank', lines(6));
  table({
    body: [['Opening balance', right(money(flow.opening))], ['Money in', right(money(flow.moneyIn), { textColor: gain })], ['Money out', right(money(flow.moneyOut), { textColor: loss })],
      [{ content: 'Closing balance', styles: { fontStyle: 'bold', fillColor: tint } }, right(money(flow.closing), { fontStyle: 'bold', fillColor: tint })], ['Held in cash', right(money(flow.cash))], ['Held in bank', right(money(flow.bank))]],
  });
  if (payment.cash.amount > 0) write('Cash from fuel is counted here once a Fuel Collection is recorded.', edge, y - 5, 8, muted);

  const pages = doc.getNumberOfPages(), made = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' });
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    write(`${report.site}, ${formatDate(report.date)}. Made with PPMS on ${made}.`, edge, 288, 7.5, muted);
    write(`Page ${i} of ${pages}`, 210 - edge, 288, 7.5, muted, 'normal', 'right');
  }
  return doc;
}

export async function saveDailyReport(report: DailyReport) {
  const url = URL.createObjectURL((await buildDailyReport(report)).output('blob'));
  const link = document.createElement('a');
  link.href = url;
  link.download = `PPMS daily report ${report.site} ${report.date}.pdf`.replace(/[\\/:*?"<>|]/g, '-');
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
