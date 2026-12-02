import React,{useState} from 'react';
import {Row,today} from './model';
import {lastOperatingDay} from './operations';
import {reportData} from './dashboardReport';
const numeric=(value:number|undefined)=>value==null?'—':value.toLocaleString('en-PK',{minimumFractionDigits:2,maximumFractionDigits:2});
export default function DashboardReport({db,site}:{db:Row,site:string}) {
 const last=lastOperatingDay(db.shifts,site).date;
 const [mode,setMode]=useState('last'),[start,setStart]=useState(last||today),[end,setEnd]=useState(last||today);
 const from=mode==='last'?last:start,to=mode==='last'?last:end;
 const invalid=mode==='custom'&&(!from||!to||from>to);
 const {rows,expenses}=reportData(db,site,from,to);
 return <section className="panel dashboard-report">
 <div className="panel-head"><div><h2>Meter & expense report</h2><p>{site} · Business dates · This filter applies to the two tables below.</p></div></div>
 <div className="report-filter"><label>Period<select value={mode} onChange={e=>setMode(e.target.value)}><option value="last">Last operating day</option><option value="custom">Custom date range</option></select></label>{mode==='custom'?<><label>Start date<input type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label>End date<input type="date" min={start} value={end} onChange={e=>setEnd(e.target.value)}/></label></>:<span>{last||'No closed operating day'}</span>}</div>
 {invalid?<p role="alert" className="report-error">Select valid dates. End date must be on or after start date.</p>:<>
 <div className="panel-head"><div><h2>Nozzle / product meters</h2><p>First opening and last closing recorded within the range. Testing and net litres are summed across readings; revenue uses each recorded rate.</p></div></div>
 <div className="table-scroll"><table><thead><tr>{['NOZZLE / PRODUCT','OPENING','CURRENT','TESTING','NET LITERS','REVENUE'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r:Row)=><tr key={r.nozzle+'|'+r.product}><td><strong>{r.name}</strong><small>{r.productName} · {r.site}</small>{!r.records.length&&<small>No readings in this range</small>}</td><td>{numeric(r.opening)}{r.firstDate&&<small>{r.firstDate}</small>}</td><td>{numeric(r.closing)}{r.lastDate&&<small>{r.lastDate}</small>}</td><td>{r.records.length?numeric(r.testing):'—'}</td><td>{r.records.length?numeric(r.net):'—'}</td><td>{r.records.length?'Rs '+numeric(r.revenue):'—'}</td></tr>)}{!rows.length&&<tr><td colSpan={6}>No nozzles or meter readings for this selection.</td></tr>}</tbody>{rows.some((r:Row)=>r.records.length>0)&&<tfoot><tr><td colSpan={3}>Totals</td><td>{numeric(rows.reduce((n:number,r:Row)=>n+r.testing,0))}</td><td>{numeric(rows.reduce((n:number,r:Row)=>n+r.net,0))}</td><td>Rs {numeric(rows.reduce((n:number,r:Row)=>n+r.revenue,0))}</td></tr></tfoot>}</table></div>
 <div className="panel-head"><div><h2>Expense details</h2><p>{expenses.length} entries · Total Rs {numeric(expenses.reduce((n:number,r:Row)=>n+Number(r.amount),0))} · Voided entries excluded</p></div></div>
 <div className="table-scroll"><table><thead><tr>{['BUSINESS DATE / SHIFT','DESCRIPTION','SITE','PAYMENT / ACCOUNT','REFERENCE','AMOUNT'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{expenses.map((r:Row)=><tr key={r.id}><td>{r.businessDate}<small>{r.shift}</small></td><td><strong>{r.party||r.description||'Expense'}</strong><small>{r.type}</small>{r.notes&&<small>{r.notes}</small>}</td><td>{r.site}</td><td>{r.method||'—'}<small>{r.accountName}</small></td><td>{r.reference||'—'}</td><td>Rs {numeric(Number(r.amount))}</td></tr>)}{!expenses.length&&<tr><td colSpan={6}>No expenses in this date range.</td></tr>}</tbody></table></div></>}
 </section>;
}
