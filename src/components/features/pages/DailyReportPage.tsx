import { useState } from 'react';
import { ChevronLeft, ChevronRight, Download, MapPin } from 'lucide-react';
import { money, number, type Row } from '@/lib/api/model';
import { isManager } from '@/lib/api/permissions';
import { dailyReport, reportDays, type DailyReport } from '@/lib/api/stockReport';
import { formatDate, formatTime, today } from '@/lib/utils';
import { Badge, PageHeading } from '@/components/ui/Display';
import { RollingFigure } from '@/components/ui/RollingFigure';
import { Select } from '@/components/ui/Select';
import { PaymentLines } from '../PaymentLines';
import { MoneyStrip, StockTable } from '../StockSummary';
import type { PageProps } from './shared';

/** One day at one site, shown as the sheet that the PDF prints. */
export function DailyReportPage({ page }: { page: PageProps }) {
  const { db, sites, account } = page;
  const [chosen, setChosen] = useState(page.shiftSite);
  const site = page.site === 'All Sites' ? (sites.includes(chosen) ? chosen : page.shiftSite) : page.site;
  const days = reportDays(db, site), closed = days.find((d) => db.shifts.some((s: Row) => s.site === site && s.date === d && s.status === 'Closed'));
  const [picked, setPicked] = useState('');
  const date = picked || closed || days[0] || today();
  const [shiftId, setShiftId] = useState('');
  const [busy, setBusy] = useState(false);
  const report = dailyReport(db, site, date, db.shifts.some((s: Row) => s.id === shiftId && s.site === site && s.date === date) ? shiftId : undefined);
  const older = days.find((d) => d < date), newer = days.filter((d) => d > date).at(-1);

  async function download() {
    setBusy(true);
    try {
      const { saveDailyReport } = await import('@/lib/reportPdf');
      await saveDailyReport(report);
      page.notify('PDF downloaded');
    } catch (problem) {
      console.error(problem);
      page.notify('The PDF could not be made. Check your connection, then try again.');
    }
    setBusy(false);
  }

  return <>
    <PageHeading title="Daily Report" note="Check the day here, then download the same sheet as a PDF.">
      <button className="button primary" disabled={busy || !report.shifts.length} onClick={download}><Download size={17} />{busy ? 'Making the PDF…' : 'Download PDF'}</button>
    </PageHeading>
    <div className="report-bar">
      <div className="report-days">
        <button className="icon-button" aria-label="Earlier day" title="Earlier day" disabled={!older} onClick={() => setPicked(older!)}><ChevronLeft size={19} /></button>
        <input type="date" aria-label="Report date" value={date} max={today()} onChange={(e) => e.target.value && setPicked(e.target.value)} />
        <button className="icon-button" aria-label="Later day" title="Later day" disabled={!newer} onClick={() => setPicked(newer!)}><ChevronRight size={19} /></button>
      </div>
      {!isManager(account) && page.site === 'All Sites' && sites.length > 1 && <Select aria-label="Report site" icon={MapPin} value={site} onChange={(name) => { setChosen(name); setPicked(''); }} options={sites} />}
      {report.day.length > 1 && <Select aria-label="Report shift" value={report.shifts.length === 1 ? report.shifts[0].id : ''} onChange={setShiftId}
        options={[{ id: '', name: `All ${report.day.length} shifts` }, ...report.day.map((s, i) => ({ id: s.id, name: `Shift ${i + 1}`, note: formatTime(s.start) }))]} />}
    </div>
    {report.shifts.length
      ? <Sheet key={site + date + report.shifts.length} db={db} report={report} />
      : <section className="panel"><div className="report-empty" role="status"><strong>No shift on {formatDate(date)}</strong><p>{older || newer ? 'Use the arrows to go to a day with a shift.' : `Open a shift at ${site || 'a site'} to start its first report.`}</p></div></section>}
  </>;
}

function Sheet({ db, report }: { db: Row; report: DailyReport }) {
  const { stock, totals, shifts } = report;
  return (
    <article className="report-sheet" aria-label={'Daily report for ' + formatDate(report.date)}>
      <header>
        <div><h2>{report.site}</h2><p>{formatDate(report.date)}</p></div>
        <dl>
          <div><dt>Manager</dt><dd>{report.managers}</dd></div>
          <div><dt>{shifts.length > 1 ? 'Shifts' : 'Shift'}</dt><dd>{shifts.map((s) => <span key={s.id}>{formatTime(s.start)} to {s.end ? formatTime(s.end) : 'now'}</span>)}</dd></div>
          <div><dt>Status</dt><dd><Badge>{report.open ? 'Open' : 'Closed'}</Badge></dd></div>
        </dl>
      </header>
      {report.open && <p className="sheet-note" role="status">This shift is still open, so the figures can change until it is closed.</p>}

      <div className="sheet-totals">
        <div><span>Sales</span><strong><RollingFigure text={money(report.total)} /></strong></div>
        <div><span>Expenses</span><strong><RollingFigure text={money(report.expenses)} /></strong></div>
        <div><span>Sales less expenses</span><strong><RollingFigure text={money(report.total - report.expenses)} /></strong><small>Before fuel cost</small></div>
        <div><span>Net cash after expenses</span><strong><RollingFigure text={money(report.payment.cash.amount - report.expenses)} /></strong><small>Fuel cash less expenses</small></div>
        <div><span>Fuel sold</span><strong><RollingFigure text={number(report.volume)} /> L</strong><small>Without testing</small></div>
      </div>

      <section aria-label="Tank stock"><h3>Tank stock in litres</h3><StockTable db={db} rows={stock} totals={totals} /></section>

      <section aria-label="Nozzle readings"><h3>Nozzle readings</h3>
        <div className="table-scroll"><table className="sheet-nozzles">
          <thead><tr>{['Nozzle', 'Opening', 'Closing', 'Testing', 'Sold (L)', 'Rate', 'Amount'].map((name) => <th key={name}>{name}</th>)}</tr></thead>
          {stock.map((t) => <tbody key={t.id}>
            <tr className="sheet-group"><th colSpan={7} scope="rowgroup">{t.name}<span>{t.productName}</span></th></tr>
            {t.meters.map((m) => <tr key={m.id}><td>{m.name}</td><td data-label="Opening">{number(m.opening)}</td><td data-label="Closing">{number(m.closing)}</td><td data-label="Testing">{number(m.testing)}</td><td data-label="Sold (L)">{number(m.net)}</td><td data-label="Rate">{money(m.rate)}</td><td data-label="Amount"><strong>{money(m.amount)}</strong></td></tr>)}
            {!t.meters.length && <tr><td colSpan={7}>No readings yet.</td></tr>}
          </tbody>)}
          <tfoot><tr><td>Total fuel</td><td /><td /><td /><td data-label="Sold (L)">{number(report.volume)}</td><td /><td data-label="Amount">{money(report.fuelSales)}</td></tr></tfoot>
        </table></div>
      </section>

      <div className="sheet-pair">
        <section aria-label="Sales by product"><h3>Sales by product</h3>
          <dl className="sheet-lines">{report.salesLines.map((line) => <div key={line.name}><dt><i style={{ background: line.color }} />{line.name}<small>{line.quantity}</small></dt><dd>{money(line.amount)}</dd></div>)}
            <div className="sheet-sum"><dt>Total sales</dt><dd>{money(report.total)}</dd></div></dl>
        </section>
        <section aria-label="Expenses"><h3>Expenses</h3>
          {report.expenseRows.length
            ? <dl className="sheet-lines">{report.expenseRows.map((e) => <div key={e.id}><dt>{e.party || 'Expense'}<small>{[e.accountName, e.reference].filter(Boolean).join(', ')}</small></dt><dd>{money(e.amount)}</dd></div>)}
              <div className="sheet-sum"><dt>Total expenses</dt><dd>{money(report.expenses)}</dd></div></dl>
            : <p className="sheet-none">No expenses were recorded.</p>}
        </section>
      </div>
      {report.payment.metered.litres > 0 && <section aria-label="How fuel was paid for"><h3>How fuel was paid for</h3><PaymentLines sales={report.payment} expenses={report.expenses} /></section>}
      <section aria-label="Cash and bank"><h3>Cash and bank</h3><MoneyStrip flow={report.money} />
        {report.payment.cash.amount > 0 && <p className="sheet-none sheet-after">Cash from fuel is counted here once a Fuel Collection is recorded.</p>}</section>
    </article>
  );
}
