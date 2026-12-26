import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fuelColor, liters, money, number, revenue, type Row } from '@/lib/api/model';
import { businessDate } from '@/lib/api/reportRange';
import { formatDay } from '@/lib/utils';
import { t } from '@/lib/i18n';

const compact = (value: number) => Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 }).format(value);
const tooltip = { background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 'var(--text-meta)' };
const tick = { fill: 'var(--muted)', fontSize: 'var(--text-meta)' };

/** Fuel sales for each day, with one bar per fuel. */
export function FuelSalesChart({ db, meters }: { db: Row; meters: Row[] }) {
  const [metric, setMetric] = useState('Revenue');
  const measure = metric === 'Revenue' ? revenue : liters;
  const fuels = [...new Set(meters.map((r) => r.product))].map((id) => ({ id, name: db.products.find((p: Row) => p.id === id)?.name || t('Unknown fuel') }));
  const days = [...new Set(meters.map((r) => businessDate(db, r)))].sort().map((date) => {
    const readings = meters.filter((r) => businessDate(db, r) === date);
    const totals = fuels.map((fuel) => [fuel.id, readings.filter((r) => r.product === fuel.id).reduce((n, r) => n + measure(r), 0)]);
    return { day: formatDay(date), ...Object.fromEntries(totals) };
  });

  return (
    <section className="panel sales-panel">
      <div className="panel-head">
        <h2>{t('Fuel sales by day')}</h2>
        <div className="mini-tabs">{['Revenue', 'Litres'].map((name) => <button key={name} aria-pressed={metric === name} className={metric === name ? 'selected' : ''} onClick={() => setMetric(name)}>{t(name)}</button>)}</div>
      </div>
      {days.length ? <>
        <div className="bar-chart" dir="ltr"><ResponsiveContainer width="100%" height="100%">
          <BarChart data={days} barGap={4} margin={{ top: 12, right: 18, left: 0, bottom: 8 }}>
            <CartesianGrid vertical={false} stroke="var(--grid)" strokeDasharray="3 4" />
            <XAxis dataKey="day" tick={tick} tickLine={false} axisLine={false} />
            <YAxis tickFormatter={compact} tick={tick} axisLine={false} tickLine={false} />
            <Tooltip cursor={{ fill: 'var(--hover)' }} contentStyle={tooltip} formatter={(value: number) => (metric === 'Revenue' ? money(value) : t('{0} L', number(value)))} />
            {fuels.map((fuel) => <Bar key={fuel.id} dataKey={fuel.id} name={fuel.name} fill={fuelColor(db, fuel.id)} radius={[3, 3, 0, 0]} maxBarSize={28} />)}
          </BarChart>
        </ResponsiveContainer></div>
        <div className="legend">{fuels.map((fuel) => <span key={fuel.id}><i style={{ background: fuelColor(db, fuel.id) }} />{fuel.name}</span>)}</div>
      </> : <p className="empty">{t('No meter readings for these dates.')}</p>}
    </section>
  );
}

type SalesLine = { name: string; amount: number; quantity: string; color: string };
/** One bar split by product, with each product's sale, quantity and share under it. */
export function SalesByProduct({ lines, total }: { lines: SalesLine[]; total: number }) {
  const share = (amount: number) => (total ? ((amount / total) * 100).toFixed(1) : '0') + '%';
  return (
    <section className="panel sales-split" aria-label={t('Sales by product')}>
      <h2>{t('Sales by product')}</h2>
      <div className="split-bar" aria-hidden="true">{lines.filter((line) => line.amount > 0).map((line) => <i key={line.name} title={`${line.name}: ${money(line.amount)}, ${share(line.amount)}`} style={{ flexGrow: line.amount / total, background: line.color }} />)}</div>
      <ul>{lines.map((line) => <li key={line.name} className={line.amount ? undefined : 'none-sold'}>
        <span className="split-name"><i style={{ background: line.color }} />{line.name}</span>
        <strong>{money(line.amount)}</strong>
        <span className="split-detail"><span>{line.quantity}</span><span>{share(line.amount)}</span></span>
      </li>)}</ul>
    </section>
  );
}

export function RevenueBreakdown({ mix, total }: { mix: { name: string; value: number; color: string }[]; total: number }) {
  const parts = mix.filter((part) => part.value > 0);
  return (
    <section className="panel revenue-panel">
      <div className="panel-head"><h2>{t('Where revenue came from')}</h2></div>
      <div className="donut" dir="ltr">
        <ResponsiveContainer width="100%" height="100%"><PieChart>
          <Pie data={parts} dataKey="value" innerRadius={66} outerRadius={87} paddingAngle={parts.length > 1 ? 2 : 0} stroke="none" startAngle={90} endAngle={-270}>{parts.map((part) => <Cell key={part.name} fill={part.color} />)}</Pie>
          <Tooltip formatter={(value: number) => money(value)} contentStyle={tooltip} />
        </PieChart></ResponsiveContainer>
        <div className="donut-center"><span>{t('Total')}</span><strong>Rs {compact(total)}</strong></div>
      </div>
      <div className="mix-list">{mix.map((part) => <div key={part.name}><span><i style={{ background: part.color }} />{part.name}</span><b>{money(part.value)}</b><small>{total ? ((part.value / total) * 100).toFixed(1) : 0}%</small></div>)}</div>
    </section>
  );
}
