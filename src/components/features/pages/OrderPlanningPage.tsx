import { useState } from 'react';
import { ChevronLeft, ChevronRight, Droplets, MapPin } from 'lucide-react';
import type { Row } from '@/lib/api/model';
import { orderPlans, type FuelPlan, type PlanRow } from '@/lib/api/orderPlan';
import { formatDate, formatMonth, today } from '@/lib/utils';
import { PageHeading, Stats } from '@/components/ui/Display';
import { Select } from '@/components/ui/Select';
import { Tabs } from '@/components/ui/Tabs';
import { ExportButton, GainLoss, type PageProps } from './shared';
import { inEnglish, signed, t } from '@/lib/i18n';

const figure = (value: number, most = 3) => signed(value.toLocaleString('en-PK', { maximumFractionDigits: most }));
const twoPlaces = (value: number | null) => (value == null ? '—' : signed(value.toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })));
const some = (value: number) => (value ? figure(value) : '—');
const moveMonth = (month: string, by: number) => { const day = new Date(month + '-01T12:00:00Z'); day.setUTCMonth(day.getUTCMonth() + by); return day.toISOString().slice(0, 7); };
const headers = ['Date', 'Stock', 'Received', 'Total', 'Day sales', 'Dip', 'Remaining', 'Days of stock left', 'Gain or loss', 'Gain or loss %', 'Total gain or loss', 'Total sales', 'Average sales', 'Average gain or loss %'];

/** Sales and stock of each fuel by day, and how many days the stock lasts. */
export function OrderPlanningPage({ page }: { page: PageProps }) {
  const { db, sites } = page;
  const [chosen, setChosen] = useState(page.shiftSite);
  const site = page.site === 'All Sites' ? (sites.includes(chosen) ? chosen : page.shiftSite) : page.site;
  // Shifts arrive newest first.
  const lastDay: string = db.shifts.find((s: Row) => s.site === site)?.date ?? today(), latest = (lastDay > today() ? lastDay : today()).slice(0, 7);
  const [month, setMonth] = useState(lastDay.slice(0, 7));
  const [picked, setPicked] = useState('');
  const plans = orderPlans(db, site, month), plan = plans.find((p) => p.product === picked) || plans[0];

  return <>
    <PageHeading title="Order Planning" note="Sales, dip and stock of each fuel by day, and how many days the stock lasts.">
      {plan && <ExportButton onClick={() => page.exportRows('order-planning', inEnglish(() => plans.flatMap((p) => p.rows.map((r) => exported(p, r, site)))))} />}
    </PageHeading>
    <div className="report-bar">
      <div className="report-days">
        <button className="icon-button" aria-label={t('Earlier month')} title={t('Earlier month')} onClick={() => setMonth(moveMonth(month, -1))}><ChevronLeft size={19} /></button>
        <input type="month" aria-label={t('Month')} value={month} max={latest} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        <button className="icon-button" aria-label={t('Later month')} title={t('Later month')} disabled={month >= latest} onClick={() => setMonth(moveMonth(month, 1))}><ChevronRight size={19} /></button>
      </div>
      {page.site === 'All Sites' && sites.length > 1 && <Select aria-label="Site" icon={MapPin} value={site} onChange={(name) => setChosen(name)} options={sites} />}
    </div>
    {!plan ? <section className="panel"><div className="report-empty" role="status"><strong>{t('No tanks here yet.')}</strong><p>{t('Add a tank first. Its sales and stock show here once a shift is opened.')}</p></div></section> : <>
      <div className="plan-stats"><Stats items={plans.map((p) => ({ label: p.name, icon: Droplets, value: p.daysLeft == null ? '—' : t('{0} days left', twoPlaces(p.daysLeft)),
        note: p.average == null ? t('{0} L in the tanks. No finished day yet to work out the average.', figure(p.inTanks)) : t('{0} L in the tanks, about {1} L sold a day', figure(p.inTanks), figure(p.average, 0)) }))} /></div>
      {plans.length > 1 && <Tabs names={plans.map((p) => p.name)} value={plan.name} onChange={(name) => setPicked(plans.find((p) => p.name === name)!.product)} />}
      <section className="panel" aria-label={plan.name}>
        <div className="panel-head"><div><h2>{t('{0} sales and stock', plan.name)}</h2><p>{formatMonth(month)} · {plan.tanks.length > 1 ? t('{0} added together', plan.tanks.join(', ')) : plan.tanks[0]}</p></div></div>
        {plan.rows.length ? <PlanTable plan={plan} /> : <div className="report-empty" role="status"><strong>{t('Nothing in {0}', formatMonth(month))}</strong><p>{t('A day shows here once its shift is opened.')}</p></div>}
      </section>
      <p className="helper">{t('Days of stock left is the remaining stock divided by the average sales of a finished day in this month.')}{plan.rows.some((r) => r.state === 'open') && ' ' + t('The day with an open shift starts from its opening stock. Its figures are not final until the shift is closed.')}</p>
    </>}
  </>;
}

function PlanTable({ plan }: { plan: FuelPlan }) {
  return (
    <div className="table-scroll">
      <table className="plan-table">
        <thead><tr>{headers.map((name) => <th key={name}>{t(name)}</th>)}</tr></thead>
        <tbody>{plan.rows.map((r) => {
          const open = r.state === 'open';
          return <tr key={r.date} className={open ? 'plan-open' : undefined}>
            <td><strong>{formatDate(r.date)}</strong>{open && <small>{t('Shift open, running')}</small>}</td>
            <td>{figure(r.stock)}{open && <small>{t('Opening stock')}</small>}</td>
            <td>{some(r.received)}</td>
            <td>{figure(r.total)}</td>
            <td>{open && !r.sales ? '—' : <strong>{figure(r.sales)}</strong>}{!!r.testing && <small>{t('and {0} testing', figure(r.testing))}</small>}</td>
            <td>{r.dip == null ? '—' : <strong>{figure(r.dip)}</strong>}</td>
            <td>{figure(r.remaining)}</td>
            <td><strong>{twoPlaces(r.daysLeft)}</strong></td>
            <td>{r.gain == null ? '—' : <GainLoss litres={r.gain} />}</td>
            <td>{twoPlaces(r.gainPercent)}</td>
            <td>{r.totalGain == null ? '—' : <GainLoss litres={r.totalGain} />}</td>
            <td>{figure(r.totalSales)}</td>
            <td>{twoPlaces(r.averageSales)}</td>
            <td>{twoPlaces(r.averageGain)}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
  );
}

/** The same columns as on screen, for the export. */
const exported = (plan: FuelPlan, r: PlanRow, site: string): Row => ({
  Site: site, Product: plan.name, Date: r.date, Shift: r.state === 'open' ? 'Open, running' : 'Closed', Stock: r.stock, Received: r.received, Total: r.total, 'Day sales': r.sales, Testing: r.testing, Dip: r.dip ?? '', Remaining: r.remaining, 'Days of stock left': r.daysLeft ?? '',
  'Gain or loss': r.gain ?? '', 'Gain or loss %': r.gainPercent ?? '', 'Total gain or loss': r.totalGain ?? '', 'Total sales': r.totalSales, 'Average sales': r.averageSales ?? '', 'Average gain or loss %': r.averageGain ?? '',
});
