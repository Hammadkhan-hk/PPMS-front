import { useState } from 'react';
import { ChevronLeft, ChevronRight, Download, MapPin } from 'lucide-react';
import { money, number, type Row } from '@/lib/api/model';
import { isManager } from '@/lib/api/permissions';
import { dailyReport, reportDays, type DailyReport } from '@/lib/api/stockReport';
import { formatDate, formatTime, plural, today } from '@/lib/utils';
import { Badge, PageHeading } from '@/components/ui/Display';
import { RollingFigure } from '@/components/ui/RollingFigure';
import { Select } from '@/components/ui/Select';
import { CashLines } from '../CashLines';
import { MoneyStrip, StockTable } from '../StockSummary';
import type { PageProps } from './shared';
import { inEnglish, t } from '@/lib/i18n';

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
  const makeReport = () => dailyReport(db, site, date, db.shifts.some((s: Row) => s.id === shiftId && s.site === site && s.date === date) ? shiftId : undefined);
  const report = makeReport();
  const older = days.find((d) => d < date), newer = days.filter((d) => d > date).at(-1);

  async function download() {
    setBusy(true);
    try {
      const { saveDailyReport } = await import('@/lib/reportPdf');
      // The PDF is in English in every language.
      await saveDailyReport(inEnglish(makeReport));
      page.notify(t('PDF downloaded'));
    } catch (problem) {
      console.error(problem);
      page.notify(t('The PDF could not be made. Check your connection, then try again.'));
    }
    setBusy(false);
  }

  return <>
    <PageHeading title="Daily Report" note="Check the day here, then download the same sheet as a PDF.">
      <button className="button primary" disabled={busy || !report.shifts.length} onClick={download}><Download size={17} />{busy ? t('Making the PDF…') : t('Download PDF')}</button>
    </PageHeading>
    <div className="report-bar">
      <div className="report-days">
        <button className="icon-button" aria-label={t('Earlier day')} title={t('Earlier day')} disabled={!older} onClick={() => setPicked(older!)}><ChevronLeft size={19} /></button>
        <input type="date" aria-label={t('Report date')} value={date} max={today()} onChange={(e) => e.target.value && setPicked(e.target.value)} />
        <button className="icon-button" aria-label={t('Later day')} title={t('Later day')} disabled={!newer} onClick={() => setPicked(newer!)}><ChevronRight size={19} /></button>
      </div>
      {!isManager(account) && page.site === 'All Sites' && sites.length > 1 && <Select aria-label="Report site" icon={MapPin} value={site} onChange={(name) => { setChosen(name); setPicked(''); }} options={sites} />}
      {report.day.length > 1 && <Select aria-label="Report shift" value={report.shifts.length === 1 ? report.shifts[0].id : ''} onChange={setShiftId}
        options={[{ id: '', name: t('All {0} shifts', report.day.length) }, ...report.day.map((s, i) => ({ id: s.id, name: t('Shift {0}', i + 1), note: formatTime(s.start) }))]} />}
    </div>
    {report.shifts.length
      ? <Sheet key={site + date + report.shifts.length} db={db} report={report} />
      : <section className="panel"><div className="report-empty" role="status"><strong>{t('No shift on {0}', formatDate(date))}</strong><p>{older || newer ? t('Use the arrows to go to a day with a shift.') : t('Open a shift at {0} to start its first report.', site || t('a site'))}</p></div></section>}
  </>;
}

function Sheet({ db, report }: { db: Row; report: DailyReport }) {
  const { stock, totals, shifts } = report;
  return (
    <article className="report-sheet" aria-label={t('Daily report for {0}', formatDate(report.date))}>
      <header>
        <div><h2>{report.site}</h2><p>{formatDate(report.date)}</p></div>
        <dl>
          <div><dt>{t('Manager')}</dt><dd>{report.managers}</dd></div>
          <div><dt>{shifts.length > 1 ? t('Shifts') : t('Shift')}</dt><dd>{shifts.map((s) => <span key={s.id}>{t('{0} to {1}', formatTime(s.start), s.end ? formatTime(s.end) : t('now'))}</span>)}</dd></div>
          <div><dt>{t('Status')}</dt><dd><Badge>{report.open ? 'Open' : 'Closed'}</Badge></dd></div>
        </dl>
      </header>
      {report.open && <p className="sheet-note" role="status">{t('This shift is still open, so the figures can change until it is closed.')}</p>}

      <div className="sheet-totals">
        <div><span>{t('Income')}</span><strong><RollingFigure text={money(report.total)} /></strong><small>{t('Total sale')}</small></div>
        <div><span>{t('Expenses')}</span><strong><RollingFigure text={money(report.expenses)} /></strong></div>
        <div><span>{t('Credit parties')}</span><strong><RollingFigure text={money(report.cash.credit)} /></strong></div>
        <div><span>{t('Cash in hand')}</span><strong><RollingFigure text={money(report.cash.inHand)} /></strong></div>
        <div><span>{t('Fuel sold')}</span><strong><RollingFigure text={number(report.volume)} />{' '}{t('L')}</strong><small>{t('Without testing')}</small></div>
      </div>

      <section aria-label={t('Tank stock')}><h3>{t('Tank stock in litres')}</h3><StockTable db={db} rows={stock} totals={totals} /></section>

      <section aria-label={t('Nozzle readings')}><h3>{t('Nozzle readings')}</h3>
        <div className="table-scroll"><table className="sheet-nozzles">
          <thead><tr>{['Nozzle', 'Opening', 'Closing', 'Testing', 'Sold (L)', 'Rate', 'Amount'].map((name) => <th key={name}>{t(name)}</th>)}</tr></thead>
          {stock.map((tank) => <tbody key={tank.id}>
            <tr className="sheet-group"><th colSpan={7} scope="rowgroup">{tank.name}<span>{tank.productName}</span></th></tr>
            {tank.meters.map((m) => <tr key={m.id}><td>{m.name}</td><td data-label={t('Opening')}>{number(m.opening)}</td><td data-label={t('Closing')}>{number(m.closing)}</td><td data-label={t('Testing')}>{number(m.testing)}</td><td data-label={t('Sold (L)')}>{number(m.net)}</td><td data-label={t('Rate')}>{money(m.rate)}</td><td data-label={t('Amount')}><strong>{money(m.amount)}</strong></td></tr>)}
            {!tank.meters.length && <tr><td colSpan={7}>{t('No readings yet.')}</td></tr>}
          </tbody>)}
          <tfoot><tr><td>{t('Total fuel')}</td><td /><td /><td /><td data-label={t('Sold (L)')}>{number(report.volume)}</td><td /><td data-label={t('Amount')}>{money(report.fuelSales)}</td></tr></tfoot>
        </table></div>
      </section>

      <div className="sheet-pair">
        <section aria-label={t('Sales by product')}><h3>{t('Sales by product')}</h3>
          <dl className="sheet-lines">{report.salesLines.map((line) => <div key={line.name}><dt><i style={{ background: line.color }} />{line.name}<small>{line.quantity}</small></dt><dd>{money(line.amount)}</dd></div>)}
            <div className="sheet-sum"><dt>{t('Total sales')}</dt><dd>{money(report.total)}</dd></div></dl>
        </section>
        <section aria-label={t('Expenses')}><h3>{t('Expenses')}</h3>
          {report.expenseRows.length
            ? <dl className="sheet-lines">{report.expenseRows.map((e) => <div key={e.id}><dt>{e.party || t(e.category || 'Other')}<small>{[e.party && t(e.category || 'Other'), e.reference].filter(Boolean).join(', ')}</small></dt><dd>{money(e.amount)}</dd></div>)}
              <div className="sheet-sum"><dt>{t('Total expenses')}</dt><dd>{money(report.expenses)}</dd></div></dl>
            : <p className="sheet-none">{t('No expenses were recorded.')}</p>}
        </section>
      </div>
      <div className="sheet-pair">
        <section aria-label={t('Credit parties')}><h3>{t('Credit parties')}</h3>
          {report.creditRows.length
            ? <dl className="sheet-lines">{report.creditRows.map((r) => <div key={r.id}><dt>{r.customerName}<small>{r.productName}, {r.packs ? plural(r.packs, 'pack') : t('{0} L', number(r.litres))}</small></dt><dd>{money(r.amount)}</dd></div>)}
              <div className="sheet-sum"><dt>{t('Total on credit')}</dt><dd>{money(report.cash.credit)}</dd></div></dl>
            : <p className="sheet-none">{t('Nobody bought on credit.')}</p>}
        </section>
        <section aria-label={t('Cash in hand')}><h3>{t('Cash in hand')}</h3><CashLines cash={report.cash} /></section>
      </div>
      <section aria-label={t('Cash and bank')}><h3>{t('Cash and bank')}</h3><MoneyStrip flow={report.money} />
        {report.fuelSales > 0 && <p className="sheet-none sheet-after">{t('Cash from fuel is counted here once a Fuel Collection is recorded.')}</p>}</section>
    </article>
  );
}
