import React, { useState } from 'react';
import { BarChart, Bar, CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import { Row, money, number, liters, revenue } from '@/lib/api/model';

type RevenuePart = { name: string; value: number; color: string };
type Props = { meters: Row[]; products: Row[]; mix: RevenuePart[]; date: string };
const colors = ['var(--chart-one)', 'var(--chart-two)', 'var(--chart-three)'];
const tooltip = { background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8 };
export default function ManagerCharts({ meters, products, mix, date }: Props) {
  const [metric, setMetric] = useState('Revenue');
  const data = Array.from(new Set(meters.map(r => r.product))).map(id => {
    const product = products.find(p => p.id === id);
    const rows = meters.filter(r => r.product === id);
    return { name: product?.name || id, code: product?.code || id, value: rows.reduce((n, r) => n + (metric === 'Revenue' ? revenue(r) : liters(r)), 0) };
  });
  const total = mix.reduce((n, r) => n + r.value, 0);
  return <div className="chart-row"><section className="panel sales-panel">
    <div className="panel-head"><div><h2>Fuel sales performance</h2><p>By fuel product · {date}</p></div>
      <div className="mini-tabs">{['Revenue', 'Volume'].map(x => <button key={x} aria-pressed={metric === x} className={metric === x ? 'selected' : ''} onClick={() => setMetric(x)}>{x}</button>)}</div></div>
    {data.length ? <><div className="chart-caption">{metric === 'Revenue' ? 'REVENUE (PKR)' : 'VOLUME (LITRES)'}</div><div className="bar-chart"><ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 12, right: 18, left: 0, bottom: 8 }}><CartesianGrid vertical={false} stroke="var(--grid)" strokeDasharray="3 4" />
        <XAxis dataKey="code" tick={{ fill: 'var(--muted)', fontSize: 'var(--text-meta)' }} tickLine={false} axisLine={false} />
        <YAxis tickFormatter={v => Intl.NumberFormat('en', { notation: 'compact' }).format(v)} tick={{ fill: 'var(--muted)', fontSize: 'var(--text-meta)' }} axisLine={false} tickLine={false} />
        <Tooltip cursor={{ fill: 'var(--hover)' }} contentStyle={tooltip} formatter={(v: number) => [metric === 'Revenue' ? money(v) : number(v) + ' L', metric]} />
        <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={64}>{data.map((r, i) => <Cell key={r.code} fill={colors[i % colors.length]} />)}</Bar></BarChart></ResponsiveContainer></div>
      <div className="legend">{data.map((r, i) => <span key={r.code}><i style={{ background: colors[i % colors.length] }} />{r.name}</span>)}</div></> : <p className="empty">No meter readings for this date range.</p>}</section>
    <section className="panel revenue-panel"><div className="panel-head"><div><h2>Revenue breakdown</h2><p>Revenue by source · {date}</p></div></div>
      <div className="donut"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={mix.filter(r => r.value > 0)} dataKey="value" innerRadius={66} outerRadius={87} paddingAngle={2} stroke="none" startAngle={90} endAngle={-270}>{mix.filter(r => r.value > 0).map(r => <Cell key={r.name} fill={r.color} />)}</Pie><Tooltip formatter={(v: number) => money(v)} contentStyle={tooltip} /></PieChart></ResponsiveContainer>
        <div className="donut-center"><span>Total revenue</span><strong>Rs {Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 }).format(total)}</strong></div></div>
      <div className="mix-list">{mix.map(r => <div key={r.name}><span><i style={{ background: r.color }} />{r.name}</span><b>{money(r.value)}</b><small>{total ? (100 * r.value / total).toFixed(1) : 0}%</small></div>)}</div></section></div>;
}
