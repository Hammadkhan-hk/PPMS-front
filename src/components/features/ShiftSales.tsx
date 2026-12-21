import React, { useState } from 'react';
import {Plus,Receipt,ChevronDown} from 'lucide-react';
import { Row } from '@/lib/api/model';
import { allocation, shiftOrder } from '@/lib/api/operations';
import { formatDate } from '@/lib/utils';
import { FormError, PageHeading } from '@/components/ui/Display';

export type OpsProps = {db: Row; site: string; sites: string[]; save: (next: Row, action: string) => void; notify: (text: string) => void};
const fmt = (n: number) => n.toLocaleString('en-GB', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const fields = [['credit','Credit sales'], ['card','QR and card'], ['own','Own use and testing']];
export function ShiftSales(props: OpsProps & {onlyOpenShift?:boolean;onExpense:(shift:Row)=>void}) {
  const [local,setLocal] = useState(props.sites[0]||'');
  const site = props.site === 'All Sites' ? local : props.site;
  const shifts = props.db.shifts.filter((r: Row) => r.site === site && (!props.onlyOpenShift || r.status === 'Open')).sort(shiftOrder);
  const [selected,setSelected] = useState('');
  const shift = shifts.find((s: Row) => s.id === selected) || shifts[0];
  return <><PageHeading title="Cash and Credit Sales" note="Split each shift's fuel into cash, credit, card and own use."/>
    <section className="panel"><div className="filterbar"><div className="filter-right sales-filters">{props.site === 'All Sites' && <label>Site<select value={local} onChange={e=>setLocal(e.target.value)}>{props.sites.map(s=><option key={s}>{s}</option>)}</select></label>}
    <label>Shift at {site}<select value={shift?.id || ''} onChange={e=>setSelected(e.target.value)}>{shifts.map((s: Row)=><option key={s.id} value={s.id}>{formatDate(s.date)} · {s.status}</option>)}</select></label></div></div>
    {shift ? <Breakdown key={shift.id} {...props} shift={shift}/> : <div className="empty">No shifts recorded for this site.</div>}</section></>;
}
function Breakdown({db,shift,save,notify,onExpense}: OpsProps & {shift: Row;onExpense:(shift:Row)=>void}) {
  const [draft,setDraft] = useState<Row>({});
  const [error,setError] = useState('');
  const closed = shift.status !== 'Open';
  const meters = db.meters.filter((m: Row) => m.shift === shift.id);
  const columns = db.products.filter((p: Row) => p.category === 'Fuel' && (p.status === 'Active' || meters.some((m: Row)=>m.product===p.id))).map((p: Row) => {
    const rows = meters.filter((r: Row) => r.product === p.id);
    const nozzles = [...new Set(rows.map((r: Row) => db.nozzles.find((n: Row)=>n.id===r.nozzle)?.name || r.nozzle))];
    const total = rows.reduce((n: number,r: Row)=>n+r.closing-r.opening,0);
    const testing = rows.reduce((n: number,r: Row)=>n+Number(r.testing||0),0);
    const values = {credit:0, card:0, own:testing, ...db.allocations?.[shift.id]?.[p.id], ...draft[p.id]};
    const grossAmount=rows.reduce((n:number,r:Row)=>n+(r.closing-r.opening)*r.rate,0);
    return {unitRate:total?grossAmount/total:0,p, nozzles, has: !!rows.length, total, testing, values, ...allocation(total, Number(values.credit), Number(values.card), Number(values.own))};
  });
  const invalid = columns.filter((c: Row)=>c.has && !c.valid);
  const cashAmount=columns.filter((c:Row)=>c.has).reduce((n:number,c:Row)=>n+c.cash*c.unitRate,0);
  const expenses=db.transactions.filter((r:Row)=>r.site===shift.site&&r.shift===shift.id&&r.type==='Expense'&&r.status!=='Void');
  const expenseAmount=expenses.reduce((n:number,r:Row)=>n+Number(r.amount),0);
  function submit(e: React.FormEvent) {
    e.preventDefault(); if (closed || invalid.length) return;
    const next = structuredClone(db); next.allocations ??= {}; next.allocations[shift.id] = {};
    for (const c of columns.filter((c: Row)=>c.has)) {
      const v = c.values;
      next.allocations[shift.id][c.p.id] = {credit:Number(v.credit),card:Number(v.card), ...(Number(v.own)===c.testing ? {} : {own:Number(v.own)})};
    }
    try {
      save(next,'Saved sales breakdown · '+shift.id); setDraft({}); setError(''); notify('Sales breakdown saved');
    } catch (problem) { setError((problem as Error).message); }
  }
  return <form onSubmit={submit}><div className="panel-head"><h2 className="sales-summary-title">Litres sold</h2></div><div className="table-scroll"><table className="ops-summary"><thead><tr><th>Product</th>{columns.map((c: Row)=><th key={c.p.id}>{c.p.name}<small className="block muted">{c.p.code} · {c.nozzles.join(', ') || 'No readings'}</small></th>)}</tr></thead>
    <tbody><tr><th>Total sales</th>{columns.map((c: Row)=><td key={c.p.id}>{c.has ? fmt(c.total) : '—'}</td>)}</tr>
    {fields.map(([key,label])=><tr key={key}><th>{label}</th>{columns.map((c: Row)=><td key={c.p.id}>{c.has ? <input aria-label={c.p.name+' '+label+' in litres'} type="number" min="0" step="any" disabled={closed} value={c.values[key]} onChange={e=>setDraft({...draft,[c.p.id]:{...draft[c.p.id],[key]:e.target.value}})}/> : '—'}</td>)}</tr>)}
    <tr><th>Cash sales</th>{columns.map((c: Row)=><td key={c.p.id}><strong>{c.has ? fmt(c.cash) : '—'}</strong></td>)}</tr></tbody></table></div>
    <section className="shift-expenses" aria-label="Shift expenses">
     <div className="shift-expenses-heading"><div><h2>Shift expenses</h2><p>Taken off this shift’s cash sales.</p></div><button type="button" className="button" disabled={shift.status!=='Open'} onClick={()=>onExpense(shift)}><Plus size={16}/>Add expense</button></div>
     {expenses.length?<details className="expense-disclosure"><summary><span className="expense-disclosure-label"><Receipt size={18}/>Expense details <span className="count">{expenses.length}</span></span><span className="expense-disclosure-total">Rs {fmt(expenseAmount)}<ChevronDown size={18}/></span></summary><div className="expense-detail-list">{expenses.map((r:Row)=><article className="expense-detail-row" key={r.id}><div><strong>{r.party||r.description||'Other expense'}</strong><p>{r.method||'Payment'} · {db.accounts.find((a:Row)=>a.id===r.account)?.name||'No account'} · {formatDate(r.date||shift.date)}</p>{r.reference&&<p>Ref: {r.reference}</p>}{r.notes&&<p>{r.notes}</p>}</div><strong className="expense-detail-amount">Rs {fmt(Number(r.amount))}</strong></article>)}</div></details>:<p className="expense-empty">No expenses recorded for this shift.</p>}
    </section>
    <section className="expense-summary cash-settlement" aria-label="Cash after expenses">
      <h2>Cash after expenses</h2>
      <dl><div><dt>Cash sales amount</dt><dd>{invalid.length?'—':'Rs '+fmt(cashAmount)}</dd></div><div><dt>Less: expenses</dt><dd>Rs {fmt(expenseAmount)}</dd></div><div className="settlement-net"><dt>Net cash after expenses</dt><dd><strong>{invalid.length?'—':'Rs '+fmt(cashAmount-expenseAmount)}</strong></dd></div></dl>
      <p>Uses the rates recorded with each reading. Bank expenses are included.</p>
    </section>
    <FormError>{error}</FormError>
    <div className="panel-head ops-controls"><p role="status">{closed ? 'This shift is closed. Reopen it to change these figures.' : invalid.length ? 'Credit, card and own use add up to more than the fuel sold for '+invalid.map((c: Row)=>c.p.name).join(', ')+'.' : 'Own use starts at the testing litres from the meter readings.'}</p><button className="button primary" disabled={closed || !meters.length || !!invalid.length}>Save breakdown</button></div></form>;
}
