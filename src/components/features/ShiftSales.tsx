import React, { useState } from 'react';
import {Plus,Receipt,ChevronDown} from 'lucide-react';
import { Row } from '@/lib/api/model';
import { allocation, shiftOrder } from '@/lib/api/operations';
import { formatDate } from '@/lib/utils';
import { FormError, PageHeading } from '@/components/ui/Display';
import { Select } from '@/components/ui/Select';
import { Swap } from '@/components/ui/Swap';
import { signed, t } from '@/lib/i18n';

export type OpsProps = {db: Row; site: string; sites: string[]; save: (kind: string, entry: Row) => Promise<string>; notify: (text: string) => void};
const fmt = (n: number) => signed(n.toLocaleString('en-GB', {minimumFractionDigits: 2, maximumFractionDigits: 7}));
const fields = [['credit','Credit sales'], ['card','QR and card'], ['own','Own use and testing']];
export function ShiftSales(props: OpsProps & {onlyOpenShift?:boolean;onExpense:(shift:Row)=>void}) {
  const [local,setLocal] = useState(props.sites[0]||'');
  const site = props.site === 'All Sites' ? local : props.site;
  const shifts = props.db.shifts.filter((r: Row) => r.site === site && (!props.onlyOpenShift || r.status === 'Open')).sort(shiftOrder);
  const [selected,setSelected] = useState('');
  const shift = shifts.find((s: Row) => s.id === selected) || shifts[0];
  return <><PageHeading title="Cash and Credit Sales" note="Split each shift's fuel into cash, credit, card and own use."/>
    <section className="panel"><div className="filterbar"><div className="filter-right sales-filters">{props.site === 'All Sites' && <label>{t('Site')}<Select value={local} onChange={setLocal} options={props.sites}/></label>}
    <label>{t('Shift at {0}', site)}<Select value={shift?.id || ''} onChange={setSelected} placeholder="No shifts yet" options={shifts.map((s: Row)=>({id:s.id,name:formatDate(s.date),note:t(s.status)}))}/></label></div></div>
    <Swap view={shift?.id||''}>{shift ? <Breakdown key={shift.id} {...props} shift={shift}/> : <div className="empty">{t('No shifts recorded for this site.')}</div>}</Swap></section></>;
}
function Breakdown({db,shift,save,notify,onExpense}: OpsProps & {shift: Row;onExpense:(shift:Row)=>void}) {
  const [draft,setDraft] = useState<Row>({});
  const [error,setError] = useState('');
  const [saving,setSaving] = useState(false);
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
  async function submit(e: React.FormEvent) {
    e.preventDefault(); if (closed || invalid.length || saving) return;
    const split = Object.fromEntries(columns.filter((c: Row)=>c.has).map((c: Row)=>[c.p.id,{credit:c.values.credit,card:c.values.card,own:c.values.own}]));
    setSaving(true);
    try {
      await save('Sales split',{row:shift.id,split}); setDraft({}); setError(''); notify(t('Sales breakdown saved'));
    } catch (problem) { setError((problem as Error).message); }
    setSaving(false);
  }
  return <form onSubmit={submit}><div className="panel-head"><h2 className="sales-summary-title">{t('Litres sold')}</h2></div><div className="table-scroll"><table className="ops-summary"><thead><tr><th>{t('Product')}</th>{columns.map((c: Row)=><th key={c.p.id}>{c.p.name}<small className="block muted">{c.p.code} · {c.nozzles.join(', ') || t('No readings')}</small></th>)}</tr></thead>
    <tbody><tr><th>{t('Total sales')}</th>{columns.map((c: Row)=><td key={c.p.id}>{c.has ? fmt(c.total) : '—'}</td>)}</tr>
    {fields.map(([key,label])=><tr key={key}><th>{t(label)}</th>{columns.map((c: Row)=><td key={c.p.id}>{c.has ? <input aria-label={t('{0} {1} in litres', c.p.name, t(label))} type="number" min="0" step="any" disabled={closed} value={c.values[key]} onChange={e=>setDraft({...draft,[c.p.id]:{...draft[c.p.id],[key]:e.target.value}})}/> : '—'}</td>)}</tr>)}
    <tr><th>{t('Cash sales')}</th>{columns.map((c: Row)=><td key={c.p.id}><strong>{c.has ? fmt(c.cash) : '—'}</strong></td>)}</tr></tbody></table></div>
    <section className="shift-expenses" aria-label={t('Shift expenses')}>
     <div className="shift-expenses-heading"><div><h2>{t('Shift expenses')}</h2><p>{t('Taken off this shift’s cash sales.')}</p></div><button type="button" className="button" disabled={shift.status!=='Open'} onClick={()=>onExpense(shift)}><Plus size={16}/>{t('Add expense')}</button></div>
     {expenses.length?<details className="expense-disclosure"><summary><span className="expense-disclosure-label"><Receipt size={18}/>{t('Expense details')}{' '}<span className="count">{expenses.length}</span></span><span className="expense-disclosure-total">{'Rs ' + fmt(expenseAmount)}<ChevronDown size={18}/></span></summary><div className="expense-detail-list">{expenses.map((r:Row)=><article className="expense-detail-row" key={r.id}><div><strong>{r.party||r.description || t('Other expense')}</strong><p>{t(r.method||'Payment')} · {db.accounts.find((a:Row)=>a.id===r.account)?.name || t('No account')} · {formatDate(r.date||shift.date)}</p>{r.reference&&<p>{t('Ref: {0}', r.reference)}</p>}{r.notes&&<p>{r.notes}</p>}</div><strong className="expense-detail-amount">{'Rs ' + fmt(Number(r.amount))}</strong></article>)}</div></details>:<p className="expense-empty">{t('No expenses recorded for this shift.')}</p>}
    </section>
    <section className="expense-summary cash-settlement" aria-label={t('Cash after expenses')}>
      <h2>{t('Cash after expenses')}</h2>
      <dl><div><dt>{t('Cash sales amount')}</dt><dd>{invalid.length ? '—' : 'Rs ' + fmt(cashAmount)}</dd></div><div><dt>{t('Less: expenses')}</dt><dd>{'Rs ' + fmt(expenseAmount)}</dd></div><div className="settlement-net"><dt>{t('Net cash after expenses')}</dt><dd><strong>{invalid.length ? '—' : 'Rs ' + fmt(cashAmount-expenseAmount)}</strong></dd></div></dl>
      <p>{t('Uses the rates recorded with each reading. Bank expenses are included.')}</p>
    </section>
    <FormError>{error}</FormError>
    <div className="panel-head ops-controls"><p role="status">{closed ? t('This shift is closed. Reopen it to change these figures.') : invalid.length ? t('Credit, card and own use add up to more than the fuel sold for {0}.', invalid.map((c: Row)=>c.p.name).join(', ')) : t('Own use starts at the testing litres from the meter readings.')}</p><button className="button primary" disabled={closed || saving || !meters.length || !!invalid.length}>{saving ? t('Saving…') : t('Save breakdown')}</button></div></form>;
}
