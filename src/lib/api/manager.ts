import type {Row} from './model';

export const managerPages = new Set(['Dashboard','Nozzle & Meter Readings','Cash and Credit Sales','Stock Reconciliation','Transactions','Shift History','Lubricant Sales','NFR Entry','Accounts','Customers']);
const stationTables = ['settings','tanks','nozzles','shifts','meters','transactions','sales','facilities','nfr','customers','accounts','receipts'];
export function siteStock(db:Row, site:string, product:string) {
  const saved=db.products.find((p:Row)=>p.id===product)?.stockBySite?.[site];
  if(saved!==undefined)return Number(saved);
  const movements = [...(db.receipts || []).filter((r:Row)=>r.kind==='Receive Lubricants').map((r:Row)=>({...r, quantity:r.qty})), ...db.sales.map((r:Row)=>({...r,quantity:-r.qty}))];
  // Legacy catalog balances have no station assignment. Only posted deliveries establish local stock.
  return movements.filter(r=>r.site===site && r.product===product && r.status!=='Void').sort((a,b)=>String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id))).reduce((qty,r)=>Math.max(0,qty+Number(r.quantity)),0);
}
export function managerView(full:Row, user:Row) {
  const view:Row={profile:user, users:[], priceHistory:[], audit:full.audit.filter((a:Row)=>a.site===user.site)};
  for(const key of stationTables) view[key]=(full[key]||[]).filter((r:Row)=>r.site===user.site);
  view.products=full.products.filter((p:Row)=>p.organizationId===user.organizationId).map((p:Row)=>p.category==='Lubricant'?{...p,stock:Math.min(p.stock,siteStock(full,user.site,p.id))}:p);
  view.allocations=Object.fromEntries(view.shifts.filter((s:Row)=>full.allocations?.[s.id]).map((s:Row)=>[s.id,full.allocations[s.id]]));
  return view;
}
export function mergeManager(full:Row, next:Row, user:Row) {
  const result={...full};
  for(const key of stationTables) result[key]=[...next[key].filter((r:Row)=>r.site===user.site),...(full[key]||[]).filter((r:Row)=>r.site!==user.site)];
  result.allocations={...full.allocations,...next.allocations};
  const newSales=next.sales.filter((r:Row)=>!full.sales.some((old:Row)=>old.id===r.id));
  result.products=full.products.map((p:Row)=>{if(p.organizationId!==user.organizationId||p.category!=='Lubricant')return p;const scopedProduct=next.products.find((x:Row)=>x.id===p.id);return scopedProduct?{...p,stock:p.stock-newSales.filter((s:Row)=>s.product===p.id).reduce((n:number,s:Row)=>n+s.qty,0),stockBySite:{...p.stockBySite,[user.site]:scopedProduct.stock}}:p});
  return result;
}
export async function passwordHash(password:string, salt:string) {
  const bytes=new TextEncoder();
  const key=await crypto.subtle.importKey('raw',bytes.encode(password),'PBKDF2',false,['deriveBits']);
  const hash=await crypto.subtle.deriveBits({name:'PBKDF2',salt:bytes.encode(salt),iterations:100000,hash:'SHA-256'},key,256);
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
}
