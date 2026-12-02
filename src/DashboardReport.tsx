import React from 'react';
import {Row} from './model';
import {reportData} from './dashboardReport';
const numeric=(value:number|undefined)=>value==null?'—':value.toLocaleString('en-PK',{minimumFractionDigits:2,maximumFractionDigits:2});
export default function DashboardReport({db,site,from,to,shiftIds}:{db:Row,site:string,from:string,to:string,shiftIds?:Set<string>}) {
 const invalid=from>to||(!shiftIds&&(!from||!to));
 const {rows,expenses}=reportData(db,site,from,to,shiftIds);
 return <section className="panel dashboard-report">
 {invalid?<p role="alert" className="report-error">Select valid dates. End date must be on or after start date.</p>:<>
 <div className="panel-head"><div><h2>Meter summary</h2><p>{site} · {from && to ? (from===to?from:from+' – '+to) : 'No closed operating day'}</p></div></div>
 <div className="table-scroll"><table className="meter-summary-table"><thead><tr>{['NOZZLE / PRODUCT','OPENING','CLOSING','TESTING (L)','NET LITRES','REVENUE (PKR)'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r:Row)=><tr key={r.nozzle+'|'+r.product}><td><strong>{r.name}</strong><small>{r.productName}</small>{site==='All Sites'&&<small>{r.site}</small>}{!r.records.length&&<small>No readings in this range</small>}</td><td>{numeric(r.opening)}{r.firstDate&&<small>{r.firstDate}</small>}</td><td>{numeric(r.closing)}{r.lastDate&&<small>{r.lastDate}</small>}</td><td>{r.records.length?numeric(r.testing):'—'}</td><td>{r.records.length?numeric(r.net):'—'}</td><td>{r.records.length?'Rs '+numeric(r.revenue):'—'}</td></tr>)}{!rows.length&&<tr><td colSpan={6}>No nozzles or meter readings for this selection.</td></tr>}</tbody>{rows.some((r:Row)=>r.records.length>0)&&<tfoot><tr><td colSpan={3}>Period totals</td><td>{numeric(rows.reduce((n:number,r:Row)=>n+r.testing,0))}</td><td>{numeric(rows.reduce((n:number,r:Row)=>n+r.net,0))}</td><td>Rs {numeric(rows.reduce((n:number,r:Row)=>n+r.revenue,0))}</td></tr></tfoot>}</table></div>
 <p className="meter-note">Readings in litres. Opening and closing use the first and last available readings; revenue uses each reading’s recorded rate.</p>
 <div className="panel-head expense-report-head"><div><h2>Expense details</h2><p>{expenses.length} entries · Total Rs {numeric(expenses.reduce((n:number,r:Row)=>n+Number(r.amount),0))} · Voided entries excluded</p></div></div>
 <div className="table-scroll"><table><thead><tr>{['BUSINESS DATE / SHIFT','DESCRIPTION','SITE','PAYMENT / ACCOUNT','REFERENCE','AMOUNT'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{expenses.map((r:Row)=><tr key={r.id}><td>{r.businessDate}<small>{r.shift}</small></td><td><strong>{r.party||r.description||'Expense'}</strong><small>{r.type}</small>{r.notes&&<small>{r.notes}</small>}</td><td>{r.site}</td><td>{r.method||'—'}<small>{r.accountName}</small></td><td>{r.reference||'—'}</td><td>Rs {numeric(Number(r.amount))}</td></tr>)}{!expenses.length&&<tr><td colSpan={6}>No expenses in this date range.</td></tr>}</tbody></table></div></>}
 </section>;
}
