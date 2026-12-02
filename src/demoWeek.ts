import type {Row} from './model';

// One-time, additive reporting fixtures. Never move or replace existing readings.
export function addDemoWeek(db:Row,today:string):Row {
 if(db.demoWeekVersion===1)return db;
 const site='hascol10',prefix='SAMPLE-WEEK-';
 if(!db.settings.some((s:Row)=>s.site===site))return db;
 const add=(key:string,row:Row)=>{db[key]??=[];if(!db[key].some((r:Row)=>r.id===row.id))db[key].push(row)};
 const fuels=[{id:'SAMPLE-PETROL',name:'Demo Petrol',code:'DEMO-P',price:260},{id:'SAMPLE-DIESEL',name:'Demo Diesel',code:'DEMO-D',price:275}];
 const account=prefix+'CASH';
 add('accounts',{id:account,site,name:'Demo history cash',type:'Cash',opening:30000,status:'Inactive'});
 const counters=[20000,40000],stock=[18000,18000];
 for(const [i,p] of fuels.entries()){
  add('products',{...p,category:'Fuel',status:'Active'});
  add('tanks',{id:prefix+'TANK-'+i,site,product:p.id,name:p.name+' history tank',capacity:25000,opening:18000,status:'Inactive'});
 }
 for(let offset=7;offset>=0;offset--){
  const day=new Date(today+'T12:00:00Z');day.setUTCDate(day.getUTCDate()-offset);const date=day.toISOString().slice(0,10),index=7-offset;
  const shift=prefix+'SHIFT-'+date,dips:Row={};
  for(const [i,p] of fuels.entries()){
   const gross=(i?620:850)+index*(i?73:91)+(index%2?125:0),testing=3+index%3;
   const tank=prefix+'TANK-'+i,nozzle=prefix+'NOZZLE-'+i;
   add('meters',{id:prefix+'METER-'+date+'-'+i,site,shift,date,nozzle,tank,product:p.id,opening:counters[i],closing:counters[i]+gross,testing,rate:p.price+(index>=4?2:0),final:true,status:'Posted'});
   counters[i]+=gross;stock[i]-=gross-testing;dips[tank]=stock[i];
  }
  add('shifts',{id:shift,site,date,start:date+'T00:00',end:date+'T01:00',status:'Closed',manager:'Demo history',dips,notes:'Demo report history — generated sample, not an operational shift.'});
  add('transactions',{id:prefix+'EXPENSE-'+date,site,shift,date,type:'Expense',party:['Demo cleaning','Demo generator fuel','Demo maintenance'][index%3],amount:550+index*175,account,method:'Cash',reference:prefix+'EXP-'+date,status:'Posted',notes:'Sample expense for date filter preview.'});
 }
 for(const [i,p] of fuels.entries()){
  add('nozzles',{id:prefix+'NOZZLE-'+i,site,tank:prefix+'TANK-'+i,product:p.id,name:p.name+' history meter',opening:counters[i],status:'Inactive'});
 }
 add('audit',{id:prefix+'AUDIT',site,action:'Added eight dated demo reporting days ending '+today,at:new Date().toLocaleString(),by:'PPMS'});
 db.demoWeekVersion=1;db.demoWeekEndDate=today;
 return db;
}
