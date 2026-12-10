import {addSampleData} from './sampleData';
import {addDemoWeek} from './demoWeek';
import {defaultOrganizationId, migrateOrganizations} from './roles';
export type Row = Record<string, any>;
export const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Karachi'});
export const sites=['hascol10'];
export const storageKey='ppms-hascol10-v1';
export function seed():Row {
 return {
    organizations:[{id:defaultOrganizationId,name:'Hascol 10',status:'Active'}],
    profile:{id:'U-ADMIN',name:'Hammad Zaib',email:'admin@ppms.demo',phone:'+92 300 1234567',role:'Portal Admin',organizationId:defaultOrganizationId},
    users:[{id:'U-SUPERADMIN',name:'PPMS SuperAdmin',email:'superadmin@ppms.demo',phone:'',role:'SuperAdmin',organizationId:null,status:'Active'},{id:'U-NAZAR',name:'Nazar Khan',email:'nazar@ppms.demo',phone:'',role:'Operation Manager',organizationId:defaultOrganizationId,site:sites[0],status:'Active'}],
    settings:[{id:'SITE-HASCOL10',name:sites[0],site:sites[0],organizationId:defaultOrganizationId,address:'',start:'07:00',manager:'Nazar Khan',status:'Active'}],
  products:[],tanks:[],nozzles:[],shifts:[],meters:[],transactions:[],sales:[],facilities:[],nfr:[],customers:[],accounts:[],audit:[],priceHistory:[],receipts:[],allocations:{}
 };
}
export function loadWorkspace(storage:Storage):Row {
 const saved=storage.getItem(storageKey);
 if(saved) {
    const workspace=migrateOrganizations(addDemoWeek(addSampleData(JSON.parse(saved),today),today));
  storage.setItem(storageKey,JSON.stringify(workspace));
  storage.removeItem('fuelwise-v1');
  return workspace;
 }
 const workspace=seed();
 const previous=storage.getItem('fuelwise-v1');
 if(previous) {
  try {workspace.profile=JSON.parse(previous).profile||workspace.profile} catch {}
 }
 addSampleData(workspace,today);
 addDemoWeek(workspace,today);
 const migrated=migrateOrganizations(workspace);
 storage.setItem(storageKey,JSON.stringify(migrated));
 storage.removeItem('fuelwise-v1');
 return migrated;
}
export const money=(n:number)=>'Rs '+Math.round(n||0).toLocaleString('en-PK');
export const number=(n:number)=>Math.round(n||0).toLocaleString('en-PK');
export const liters=(r:Row)=>r.closing-r.opening-r.testing;
export const revenue=(r:Row)=>liters(r)*r.rate;
export function balance(db:Row,a:Row){let b=Number(a.opening);db.transactions.filter((r:Row)=>r.status!=='Void').forEach((t:Row)=>{if(t.account===a.id)b+=['Expense','Fuel Stock Receipt','Supplier Payment','Transfer'].includes(t.type)?-t.amount:['Customer Payment','Fuel Collection','Adjustment'].includes(t.type)?t.amount:0;if(t.destination===a.id)b+=t.amount});db.sales.filter((r:Row)=>r.status!=='Void'&&r.account===a.id).forEach((r:Row)=>b+=r.qty*r.rate);db.nfr.filter((r:Row)=>r.status!=='Void'&&r.account===a.id).forEach((r:Row)=>b+=r.received);return b;}
export function outstanding(db:Row,c:Row){return c.opening+db.transactions.filter((t:Row)=>t.customer===c.id&&t.status!=='Void').reduce((v:number,t:Row)=>v+(t.type==='Customer Credit Fuel Sale'?t.amount:t.type==='Customer Payment'?-t.amount:0),0)+db.sales.filter((r:Row)=>r.customer===c.id&&r.status!=='Void').reduce((v:number,r:Row)=>v+r.qty*r.rate,0);}
