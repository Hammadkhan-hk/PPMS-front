import { ArrowLeftRight, ArrowRight, CalendarDays, ChevronRight, FileText, Fuel, HandCoins, Plus, Receipt, ShoppingBag, Users, Wallet } from 'lucide-react';
import { dashboardFigures } from '@/lib/api/dashboard';
import { liters, money, number, revenue, type Row } from '@/lib/api/model';
import { lastOperatingDay } from '@/lib/api/operations';
import { moneyFlow, stockRows } from '@/lib/api/stockReport';
import { canOpen, isManager } from '@/lib/api/permissions';
import { formatDate, formatRange } from '@/lib/utils';
import { DataTable, PageHeading, Stats } from '@/components/ui/Display';
import { PageView } from '@/components/ui/PageContent';
import { RollingFigure } from '@/components/ui/RollingFigure';
import { FuelSalesChart, RevenueBreakdown, SalesByProduct } from '../Charts';
import { CashLines } from '../CashLines';
import { DashboardReport } from '../DashboardReportView';
import { DeleteRequests } from '../ShiftDeletion';
import { MoneyStrip, StockTable } from '../StockSummary';
import { ShiftButton } from './OperationsPages';
import { DateInputs, status, total, TwoLines, type PageProps } from './shared';
import { t } from '@/lib/i18n';

export const lastDay = 'Last closed day';
const periods = [lastDay, 'Last 7 days', 'This month', 'Custom range'];

type Props = { page: PageProps; period: string; setPeriod: (period: string) => void; range: { from: string; to: string }; openSite: (site: string, page: string) => void };

export function DashboardPage({ page, period, setPeriod, range, openSite }: Props) {
  const { db, site, account } = page;
  const manager = isManager(account);
  const closedDay = period === lastDay ? lastOperatingDay(db.shifts, site) : null;
  const dates = closedDay ? { from: closedDay.date, to: closedDay.date, shiftIds: closedDay.ids } : range;
  const valid = !!dates.from && !!dates.to && dates.from <= dates.to;
  const label = formatRange(dates.from, dates.to);

  return <>
    <PageHeading title="Dashboard" note={site === 'All Sites' ? undefined : site}>
      {manager ? <ShiftButton page={page} /> : <button className="button primary" disabled={!page.sites.length} onClick={() => page.open('Transaction')}><Plus size={17} />{t('Add transaction')}</button>}
    </PageHeading>
    <DeleteRequests page={page} dashboard />
    <div className="dashboard-filters">
      <div className="period-tabs">{periods.map((name) => <button key={name} aria-pressed={period === name} className={period === name ? 'selected' : ''} onClick={() => setPeriod(name)}>{t(name)}</button>)}</div>
      <div className="date-display">{period === 'Custom range' ? <DateInputs filters={page.filters} setFilters={page.setFilters} /> : <><CalendarDays size={15} />{label}</>}</div>
    </div>
    <PageView soft view={period + label}>{valid
      ? <Figures page={page} dates={dates} label={label} openSite={openSite} />
      : <p role="status" className="info-box">{closedDay ? t('No shift has been closed yet. Close a shift, or choose other dates, to see figures here.') : t('Choose a start date and an end date.')}</p>}</PageView>
  </>;
}

function Figures({ page, dates, label, openSite }: { page: PageProps; dates: { from: string; to: string; shiftIds?: Set<string> }; label: string } & Pick<Props, 'openSite'>) {
  const { db, site, account, go } = page;
  const figures = dashboardFigures(db, site, dates);
  return <>
    <Stats items={[
      { label: 'Income', value: <RollingFigure text={money(figures.total)} />, icon: Wallet, note: t('Total sale, {0}', label) },
      { label: 'Expenses', value: <RollingFigure text={money(figures.expenses)} />, icon: Receipt, note: label },
      { label: 'Credit parties', value: <RollingFigure text={money(figures.cash.credit)} />, icon: ShoppingBag, note: 'Bought on credit' },
      { label: 'Cash in hand', value: <RollingFigure text={money(figures.cash.inHand)} />, icon: HandCoins, note: label },
    ]} />
    <Stats items={[
      { label: 'Fuel sold', value: <><RollingFigure text={number(figures.volume)} /> <small>{t('L')}</small></>, icon: Fuel, note: 'Without testing' },
      { label: 'Customers owe', value: <RollingFigure text={money(figures.credit)} />, icon: Users, note: t('On {0}', formatDate(dates.to)) },
    ]} />
    <SalesByProduct lines={figures.salesLines} total={figures.total} />
    <section className="panel section-gap cash-panel" aria-label={t('Cash in hand')}>
      <div className="panel-head"><div><h2>{t('Cash in hand')}</h2><p>{t('Income less everything that did not stay in the drawer')}</p></div>{canOpen(account, 'Expense') && <button className="button" onClick={() => go('Expense')}>{t('Open expenses')}</button>}</div>
      <div className="payment-lines"><CashLines cash={figures.cash} /></div>
    </section>
    <section className="panel stock-panel" aria-label={t('Tank stock')}>
      <div className="panel-head"><div><h2>{t('Tank stock')}</h2><p>{t('Litres at the start and end of {0}', label)}</p></div><button className="button" onClick={() => go('Daily Report')}><FileText size={17} />{t('View daily report')}</button></div>
      <StockTable db={db} rows={stockRows(db, site, dates)} showSite={site === 'All Sites'} />
      <MoneyStrip flow={moneyFlow(db, site, dates)} />
    </section>
    <div className="chart-row"><FuelSalesChart db={db} meters={figures.meters} /><RevenueBreakdown mix={figures.mix} total={figures.total} /></div>
    <DashboardReport db={db} site={site} from={dates.from} to={dates.to} shiftIds={dates.shiftIds} />
    {!isManager(account) && <div className="dashboard-second">
      <section className="panel">
        <div className="panel-head"><h2>{t('Sites')}</h2></div>
        <DataTable headers={['Site', 'Fuel sold', 'Fuel revenue', 'Latest shift', 'Open']} empty="No sites yet."
          rows={db.settings.filter((s: Row) => site === 'All Sites' || s.site === site).map((s: Row) => {
            const readings = figures.meters.filter((r) => r.site === s.site), latest = db.shifts.find((r: Row) => r.site === s.site);
            return { key: s.id || s.site, cells: [<TwoLines key="n" main={s.name} small={s.address} />, t('{0} L', number(total(readings, liters))), <strong key="r">{money(total(readings, revenue))}</strong>, latest ? status(latest) : t('None'),
              <button key="b" className="icon-button" aria-label={t('Open {0}', s.name)} title={t('Open meter readings')} onClick={() => openSite(s.site, 'Nozzle & Meter Readings')}><ChevronRight size={17} /></button>] };
          })} />
      </section>
      <section className="panel">
        <div className="panel-head"><h2>{t('Recent transactions')}</h2><button className="text-button" onClick={() => go('Transactions')}>{t('View all')}{' '}<ArrowRight size={15} /></button></div>
        <DataTable headers={['Transaction', 'Date', 'Amount']} empty="No transactions for these dates."
          rows={[...figures.transactions].sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 5).map((entry) => ({ key: entry.id, cells: [
            <div key="t" className="transaction-cell"><span className="transaction-icon"><ArrowLeftRight size={17} /></span><div><TwoLines main={t(entry.type)} small={entry.party || entry.reference} /></div></div>, formatDate(entry.date), <strong key="a">{money(entry.amount)}</strong>] }))} />
      </section>
    </div>}
  </>;
}
