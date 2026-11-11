export type Row = Record<string, any>;
export const today='2026-11-04';
export const sites=['DHA Phase 6','Shahrah-e-Faisal','Gulshan-e-Iqbal'];
export function seed(){
 const s:Row={profile:{name:'Hammad Zaib',email:'admin@ppms.demo',phone:'+92 300 1234567'},products:[{id:'P-01',name:'Petrol',code:'PMG',price:259.5,category:'Fuel',status:'Active'},{id:'P-02',name:'High-Speed Diesel',code:'HSD',price:271.5,category:'Fuel',status:'Active'},{id:'P-03',name:'Premium Petrol',code:'HOBC',price:284.8,category:'Fuel',status:'Active'},{id:'L-01',name:'Helix HX7',code:'SH-4L',brand:'Shell',pack:'4L',price:6200,stock:48,category:'Lubricant',status:'Active'},{id:'L-02',name:'Havoline Formula',code:'CH-1L',brand:'Caltex',pack:'1L',price:1850,stock:72,category:'Lubricant',status:'Active'}],users:[],settings:[],tanks:[],nozzles:[],shifts:[],meters:[],transactions:[],sales:[],facilities:[],nfr:[],customers:[],accounts:[],audit:[],priceHistory:[]};
 sites.forEach((site,i)=>{
 s.users.push({id:'U-0'+(i+1),name:['Ahmed Raza','Usman Ali','Bilal Khan'][i],email:['ahmed','usman','bilal'][i]+'@ppms.demo',phone:'+92 300 123456'+i,role:'Operation Manager',site,status:'Active'});
 s.settings.push({id:'SITE-'+i,name:site,site,address:['Khayaban-e-Ittehad, Karachi','Main Shahrah-e-Faisal, Karachi','University Road, Karachi'][i],start:'07:00',manager:s.users[i].name,status:'Active'});
 s.accounts.push({id:'A-'+i+'C',name:'Station Cash',type:'Cash',site,opening:185000+i*25000,status:'Active'},{id:'A-'+i+'B',name:'HBL Current Account',type:'Bank',bank:'HBL',number:'•••• 482'+i,site,opening:1180000+i*190000,status:'Active'});
 s.customers.push({id:'C-'+i,name:['Al-Madina Logistics','Karachi Transport Co.','Pak Distribution'][i],contact:['Omar Farooq','Ali Hassan','Danish Ahmed'][i],phone:'+92 321 765432'+i,site,limit:1000000,opening:240000+i*45000,terms:30,status:'Active',vehicles:[{id:'V-'+i,registration:['KHI-2048','KHI-8821','KHI-3090'][i],type:'Truck',driver:'Muhammad Ali',phone:'+92 300 1112233'}]});
 s.facilities.push({id:'F-'+i,name:['Express Mart','Car Wash Center','HBL ATM'][i],type:['Shopping Mart','Car Wash','ATM'][i],site,tenant:['Everyday Retail','Sparkle Auto Care','Habib Bank Ltd.'][i],rent:[85000,45000,35000][i],start:'2026-01-01',end:'2026-12-31',due:5,status:'Occupied'});
 for(let p=0;p<3;p++){s.tanks.push({id:`T-${i}${p}`,name:`Tank 0${p+1}`,site,product:s.products[p].id,capacity:20000,opening:[14200,9800,6200][p]-i*700});s.nozzles.push({id:`N-${i}${p}`,name:`Nozzle 0${p+1}`,site,tank:`T-${i}${p}`,product:s.products[p].id,opening:125400+p*36000+i*9000,status:'Active'});}
 for(let d=0;d<7;d++){
 const date=new Date(Date.UTC(2026,10,4-d)).toISOString().slice(0,10),id=`SH-${1104-d}-${i+1}`;
 s.shifts.push({id,date,site,status:d===0?'Open':'Closed',manager:s.users[i].name,start:date+'T07:00',end:d===0?'':new Date(Date.parse(date)+86400000).toISOString().slice(0,10)+'T07:00',notes:'',dips:{}});
 for(let p=0;p<3;p++){
 const n=s.nozzles[i*3+p],net=[1750,1480,460][p]*(1-i*.17)*(1-d*.035+Math.sin(d+i)*.07),open=n.opening-d*4500;
 s.meters.push({id:`M-${i}${p}${d}`,site,shift:id,date,nozzle:n.id,tank:n.tank,product:n.product,opening:open,closing:open+Math.round(net)+5,testing:5,rate:s.products[p].price,final:d>0});
 }
 s.sales.push({id:`LS-${i}${d}`,site,shift:id,date,product:'L-01',qty:2+i,rate:6200,account:'A-'+i+'C',method:'Cash',status:'Posted'});
 s.transactions.push({id:`TX-${i}${d}`,site,shift:id,date,type:'Expense',party:['Station electricity','Staff refreshments','Maintenance'][i],amount:4200+i*750,account:'A-'+i+'C',method:'Cash',status:'Posted',reference:`EXP-${i}${d}`});
 s.transactions.push({id:`CL-${i}${d}`,site,shift:id,date,type:'Fuel Collection',party:'Daily cash collection',amount:350000-i*50000,account:'A-'+i+'C',method:'Cash',status:'Posted',reference:`COL-${i}${d}`});
 }
 s.nfr.push({id:'NFR-'+i,site,shift:`SH-1104-${i+1}`,date:today,facility:'F-'+i,period:'2026-11',amount:s.facilities[i].rent,received:i===1?0:s.facilities[i].rent,account:'A-'+i+'B',due:'2026-11-05',status:'Posted'});
 });
 for (const product of s.products.filter((p:Row)=>p.category==='Lubricant')) {
   product.stockBySite=Object.fromEntries(sites.map(site=>[site,product.stock/sites.length]));
 }
 return s;
}
export const money=(n:number)=>'Rs '+Math.round(n||0).toLocaleString('en-PK');
export const number=(n:number)=>Math.round(n||0).toLocaleString('en-PK');
export const liters=(r:Row)=>r.closing-r.opening-r.testing;
export const revenue=(r:Row)=>liters(r)*r.rate;
export function balance(db:Row,a:Row){let b=Number(a.opening);db.transactions.filter((r:Row)=>r.status!=='Void').forEach((t:Row)=>{if(t.account===a.id)b+=['Expense','Fuel Stock Receipt','Supplier Payment','Transfer'].includes(t.type)?-t.amount:['Customer Payment','Fuel Collection','Adjustment'].includes(t.type)?t.amount:0;if(t.destination===a.id)b+=t.amount});db.sales.filter((r:Row)=>r.status!=='Void'&&r.account===a.id).forEach((r:Row)=>b+=r.qty*r.rate);db.nfr.filter((r:Row)=>r.status!=='Void'&&r.account===a.id).forEach((r:Row)=>b+=r.received);return b;}
export function outstanding(db:Row,c:Row){return c.opening+db.transactions.filter((t:Row)=>t.customer===c.id&&t.status!=='Void').reduce((v:number,t:Row)=>v+(t.type==='Customer Credit Fuel Sale'?t.amount:t.type==='Customer Payment'?-t.amount:0),0)+db.sales.filter((r:Row)=>r.customer===c.id&&r.status!=='Void').reduce((v:number,r:Row)=>v+r.qty*r.rate,0);}
