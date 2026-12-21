import {defaultOrganizationId, migrateOrganizations} from './roles';
export type Row = Record<string, any>;
export const storageKey='ppms-hascol10-v1';
export function seed():Row {
 return {
    organizations:[{id:defaultOrganizationId,name:'PPMS Organization',status:'Active'}],
    profile:{id:'U-SUPERADMIN',name:'System Administrator',email:'superadmin@ppms.com',phone:'',role:'SuperAdmin',organizationId:null},
    users:[{id:'U-SUPERADMIN',name:'System Administrator',email:'superadmin@ppms.com',phone:'',role:'SuperAdmin',organizationId:null,status:'Active'}],
    settings:[],
  products:[],tanks:[],nozzles:[],shifts:[],meters:[],transactions:[],sales:[],facilities:[],nfr:[],customers:[],accounts:[],audit:[],priceHistory:[],receipts:[],allocations:{}
 };
}
export function loadWorkspace(storage:Storage):Row {
 const saved=storage.getItem(storageKey);
 const workspace=seed();
 if(saved) {
  try {
   const migrated=migrateOrganizations({...workspace,...JSON.parse(saved)});
   storage.setItem(storageKey,JSON.stringify(migrated));
   storage.removeItem('fuelwise-v1');
   return migrated;
  } catch(error) {
   // Never let a fresh start overwrite records that might still be recoverable.
   console.error('Saved PPMS data could not be read. A copy was kept.',error);
   storage.setItem(storageKey+'-unreadable',saved);
  }
 }
 const previous=storage.getItem('fuelwise-v1');
 if(previous) {
  try {workspace.profile=JSON.parse(previous).profile||workspace.profile} catch {}
 }
 const migrated=migrateOrganizations(workspace);
 storage.setItem(storageKey,JSON.stringify(migrated));
 storage.removeItem('fuelwise-v1');
 return migrated;
}
export const money=(n:number)=>'Rs '+(n||0).toLocaleString('en-PK',{minimumFractionDigits:2,maximumFractionDigits:2});
export const number=(n:number)=>(n||0).toLocaleString('en-PK',{minimumFractionDigits:2,maximumFractionDigits:2});
export const liters=(r:Row)=>r.closing-r.opening-r.testing;
export const revenue=(r:Row)=>liters(r)*r.rate;
const moneyOut=['Expense','Fuel Stock Receipt','Supplier Payment','Transfer'];
const moneyIn=['Customer Payment','Fuel Collection','Adjustment'];
export function balance(db:Row,a:Row):number {
 const live=(rows:Row[])=>rows.filter(r=>r.status!=='Void');
 let total=Number(a.opening)||0;
 for(const t of live(db.transactions)) {
  if(t.account===a.id) total+=moneyOut.includes(t.type)?-t.amount:moneyIn.includes(t.type)?t.amount:0;
  if(t.type==='Transfer'&&t.destination===a.id) total+=t.amount;
 }
 for(const r of live(db.sales)) if(r.account===a.id) total+=r.qty*r.rate;
 for(const r of live(db.nfr)) if(r.account===a.id) total+=r.received;
 return total;
}
export function outstanding(db:Row,c:Row):number {
 let total=Number(c.opening)||0;
 for(const t of db.transactions) if(t.customer===c.id&&t.status!=='Void') total+=t.type==='Customer Credit Fuel Sale'?t.amount:t.type==='Customer Payment'?-t.amount:0;
 // Older cash sales can carry a customer who was picked before the payment method changed. Those are already paid.
 for(const r of db.sales) if(r.customer===c.id&&r.status!=='Void'&&!r.account) total+=r.qty*r.rate;
 return total;
}
