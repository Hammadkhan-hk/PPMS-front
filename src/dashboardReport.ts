import type {Row} from './model';

export function reportData(db:Row, site:string, from:string, to:string, shiftIds?:Set<string>) {
 const shifts=new Map<string,Row>(db.shifts.map((s:Row)=>[s.id,s]));
 const dateOf=(r:Row)=>shifts.get(r.shift)?.date || r.businessDate || r.date || '';
 const included=(r:Row)=>!!from&&!!to&&from<=to&&r.status!=='Void'&&(!shiftIds||shiftIds.has(r.shift))&&(site==='All Sites'||r.site===site)&&dateOf(r)>=from&&dateOf(r)<=to;
 const meters=db.meters.map((r:Row,index:number)=>({...r,_index:index})).filter(included).sort((a:Row,b:Row)=>dateOf(a).localeCompare(dateOf(b))||String(shifts.get(a.shift)?.start||'').localeCompare(String(shifts.get(b.shift)?.start||''))||a._index-b._index);
 const nozzles=db.nozzles.filter((n:Row)=>(site==='All Sites'||n.site===site)&&(n.status==='Active'||meters.some((m:Row)=>m.nozzle===n.id)));
 const groups=new Map<string,Row>();
 for(const n of nozzles)groups.set(n.id+'|'+n.product,{nozzle:n.id,product:n.product,name:n.name,site:n.site,records:[]});
 for(const m of meters){const key=m.nozzle+'|'+m.product;if(!groups.has(key))groups.set(key,{nozzle:m.nozzle,product:m.product,name:db.nozzles.find((n:Row)=>n.id===m.nozzle)?.name||m.nozzle,site:m.site,records:[]});groups.get(key)!.records.push(m)}
 const rows=[...groups.values()].map(g=>{const rs=g.records;return {...g,productName:db.products.find((p:Row)=>p.id===g.product)?.name||g.product,opening:rs[0]?.opening,closing:rs.at(-1)?.closing,firstDate:rs[0]&&dateOf(rs[0]),lastDate:rs.length&&dateOf(rs.at(-1)),testing:rs.reduce((n:number,r:Row)=>n+Number(r.testing),0),net:rs.reduce((n:number,r:Row)=>n+r.closing-r.opening-r.testing,0),revenue:rs.reduce((n:number,r:Row)=>n+(r.closing-r.opening-r.testing)*r.rate,0)}});
 const expenses=db.transactions.filter((r:Row)=>r.type==='Expense'&&included(r)).map((r:Row)=>({...r,businessDate:dateOf(r),accountName:db.accounts.find((a:Row)=>a.id===r.account)?.name||r.account||'—'})).sort((a:Row,b:Row)=>b.businessDate.localeCompare(a.businessDate));
 return {rows,expenses};
}
