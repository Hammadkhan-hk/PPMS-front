import React from 'react';
import {Fuel,Receipt} from 'lucide-react';
import {Row} from '@/lib/api/model';
import {reportData} from '@/lib/api/dashboardReport';
import {formatDate,formatRange,plural} from '@/lib/utils';
function ReportEmpty({kind}:{kind:string}){return <div className="report-empty" role="status"><strong>No {kind}</strong><p>Nothing was recorded for these dates.</p></div>}
const numeric=(value:number|undefined)=>value==null?'—':value.toLocaleString('en-PK',{minimumFractionDigits:2,maximumFractionDigits:2});
export function DashboardReport({db,site,from,to,shiftIds}:{db:Row,site:string,from:string,to:string,shiftIds?:Set<string>}) {
 const invalid=from>to||(!shiftIds&&(!from||!to));
 const {rows,expenses}=reportData(db,site,from,to,shiftIds);
 const hasMeters=rows.some((r:Row)=>r.records.length>0);
 const dateLabel=formatRange(from,to);
 if(invalid)return <p role="alert" className="panel report-error">Choose a start date and an end date. The end date cannot be before the start.</p>;
 return <div className="dashboard-report-stack">
 <section className="panel dashboard-report meter-card" aria-label="Meter summary">
 <div className="panel-head report-card-heading"><div className="report-card-title"><span className="report-card-icon"><Fuel size={22}/></span><div><h2>Meter summary</h2><p>{site} · {dateLabel}</p></div></div><span className="report-count">{plural(hasMeters?rows.length:0,'nozzle')}</span></div>
 {hasMeters?<><div className="table-scroll"><table className="meter-summary-table"><thead><tr>{['NOZZLE / PRODUCT','OPENING','CLOSING','TESTING (L)','NET LITRES','REVENUE (PKR)'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r:Row)=><tr key={r.nozzle+'|'+r.product}><td><strong>{r.name}</strong><small>{r.productName}</small>{site==='All Sites'&&<small>{r.site}</small>}{r.records.length?<small>{plural(r.dayCount,'day')} · {plural(r.records.length,'reading')}</small>:<small>No readings in this range</small>}</td><td>{numeric(r.opening)}{r.firstDate&&<small>{formatDate(r.firstDate)}</small>}</td><td>{numeric(r.closing)}{r.lastDate&&<small>{formatDate(r.lastDate)}</small>}</td><td>{r.records.length?numeric(r.testing):'—'}</td><td>{r.records.length?numeric(r.net):'—'}</td><td>{r.records.length?'Rs '+numeric(r.revenue):'—'}</td></tr>)}</tbody><tfoot><tr><td colSpan={3}>Total</td><td>{numeric(rows.reduce((n:number,r:Row)=>n+r.testing,0))}</td><td>{numeric(rows.reduce((n:number,r:Row)=>n+r.net,0))}</td><td>Rs {numeric(rows.reduce((n:number,r:Row)=>n+r.revenue,0))}</td></tr></tfoot></table></div>
 <details className="report-help"><summary>How this is worked out</summary><p>Opening is the first reading in these dates and closing is the last. Net litres leave out testing. Revenue uses the rate that applied when each reading was taken, so later price changes do not affect it.</p></details></>:<ReportEmpty kind="meter readings"/>}
 </section>
 <section className="panel dashboard-report expense-card" aria-label="Expenses">
 <div className="panel-head report-card-heading"><div className="report-card-title"><span className="report-card-icon"><Receipt size={22}/></span><div><h2>Expenses</h2><p>{site} · {dateLabel} · {expenses.length} {expenses.length===1?'entry':'entries'}</p></div></div><div className="report-expense-total"><span>Total</span><strong>Rs {numeric(expenses.reduce((n:number,r:Row)=>n+Number(r.amount),0))}</strong></div></div>
 {expenses.length?<><div className="table-scroll"><table><thead><tr>{['BUSINESS DATE / SHIFT','DESCRIPTION','SITE','PAYMENT / ACCOUNT','REFERENCE','AMOUNT'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{expenses.map((r:Row)=><tr key={r.id}><td>{formatDate(r.businessDate)}<small>{r.shift}</small></td><td><strong>{r.party||r.description||'Expense'}</strong><small>{r.type}</small>{r.notes&&<small>{r.notes}</small>}</td><td>{r.site}</td><td>{r.method||'—'}<small>{r.accountName}</small></td><td>{r.reference||'—'}</td><td>Rs {numeric(Number(r.amount))}</td></tr>)}</tbody></table></div><p className="meter-note">Voided expenses are left out.</p></>:<ReportEmpty kind="expenses"/>}
 </section></div>;
}
