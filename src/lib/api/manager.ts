import type {Row} from './model';
import {mergeUsers, syncProfile} from './roles';

const stationTables = ['settings','tanks','nozzles','shifts','meters','transactions','sales','facilities','nfr','customers','accounts','receipts'];
export function siteStock(db:Row, site:string, product:string) {
  const saved=db.products.find((p:Row)=>p.id===product)?.stockBySite?.[site];
  if(saved!==undefined)return Number(saved);
  const movements = [...(db.receipts || []).filter((r:Row)=>r.kind==='Receive Lubricants').map((r:Row)=>({...r, quantity:r.qty})), ...db.sales.map((r:Row)=>({...r,quantity:-r.qty}))];
  // Legacy catalog balances have no station assignment. Only posted deliveries establish local stock.
  return movements.filter(r=>r.site===site && r.product===product && r.status!=='Void').sort((a,b)=>String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id))).reduce((qty,r)=>Math.max(0,qty+Number(r.quantity)),0);
}
const ownedBy=(user:Row)=>(r:Row)=>r.site===user.site&&(!r.organizationId||r.organizationId===user.organizationId);
export function managerView(full:Row, user:Row) {
  const view:Row={profile:user, organizations:(full.organizations||[]).filter((o:Row)=>o.id===user.organizationId), users:[user], priceHistory:[], audit:full.audit.filter(ownedBy(user))};
  for(const key of stationTables) view[key]=(full[key]||[]).filter(ownedBy(user));
  view.products=full.products.filter((p:Row)=>p.organizationId===user.organizationId).map((p:Row)=>p.category==='Lubricant'?{...p,stock:Math.min(p.stock,siteStock(full,user.site,p.id))}:p);
  view.allocations=Object.fromEntries(view.shifts.filter((s:Row)=>full.allocations?.[s.id]).map((s:Row)=>[s.id,full.allocations[s.id]]));
  return view;
}
/** True once other records point at this one, so its site, product or opening figure can no longer change. */
export function hasHistory(db:Row, id?:string) {
  if(!id) return false;
  const tables=['nozzles','tanks','meters','transactions','sales','nfr','receipts','priceHistory'];
  const links=['nozzle','tank','product','account','destination','customer','facility'];
  return tables.some(table=>(db[table]||[]).some((r:Row)=>links.some(link=>r[link]===id)))
    || db.shifts.some((s:Row)=>Object.hasOwn(s.dips||{},id));
}
/** Saves a manager's work. Anything docs/ROLE_ACCESS.md does not let them change is taken from the stored copy instead. */
export function mergeManager(full:Row, next:Row, user:Row) {
  const mine=ownedBy(user);
  const result={...full};
  const stored=(key:string):Row[]=>full[key]||[];
  const incoming=(key:string):Row[]=>(next[key]||[]).filter(mine);
  const added=(key:string):Row[]=>{
    const known=new Set(stored(key).map(r=>r.id));
    return incoming(key).filter(r=>!known.has(r.id)).map(r=>({...r,organizationId:r.organizationId||user.organizationId}));
  };
  const edited=(key:string, allowed:(old:Row)=>boolean, change:(old:Row,edit:Row)=>Row=(_,edit)=>edit)=>{
    const edits=new Map(incoming(key).map(r=>[r.id,r]));
    return stored(key).map(old=>edits.has(old.id)&&mine(old)&&allowed(old)?change(old,edits.get(old.id)!):old);
  };
  const wasOpen=new Set(stored('shifts').filter(s=>mine(s)&&s.status==='Open').map(s=>s.id));

  for(const key of ['transactions','sales','receipts']) result[key]=[...added(key),...stored(key)];
  result.shifts=[...added('shifts'),...edited('shifts',old=>wasOpen.has(old.id))];
  result.meters=[...edited('meters',old=>wasOpen.has(old.shift)),...added('meters')];
  result.nfr=[...added('nfr'),...edited('nfr',()=>true,(old,edit)=>({...old,received:edit.received,account:edit.account}))];
  // Managers set up the tanks and nozzles at their own site. A tank with records behind it can never be deleted.
  for(const key of ['tanks','nozzles']) {
    const kept=new Set(incoming(key).map(r=>r.id));
    result[key]=[...added(key),...edited(key,()=>true)].filter(r=>!mine(r)||kept.has(r.id)||hasHistory(full,r.id));
  }

  const ownShifts=new Set([...wasOpen,...added('shifts').map(s=>s.id)]);
  result.allocations={...full.allocations,...Object.fromEntries(Object.entries(next.allocations||{}).filter(([id])=>ownShifts.has(id)))};

  const total=(rows:Row[],product:string)=>rows.filter(r=>r.product===product).reduce((n,r)=>n+Number(r.qty),0);
  const sold=added('sales'), received=added('receipts').filter(r=>r.kind==='Receive Lubricants');
  result.products=stored('products').map(p=>{
    const change=total(received,p.id)-total(sold,p.id);
    if(!change||p.organizationId!==user.organizationId||p.category!=='Lubricant')return p;
    return {...p,stock:Number(p.stock||0)+change,stockBySite:{...p.stockBySite,[user.site]:Math.max(0,siteStock(full,user.site,p.id)+change)}};
  });
  result.users=mergeUsers(stored('users'),next,user);
  return syncProfile(result);
}
