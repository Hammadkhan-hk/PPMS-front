import type {Row} from './model';

export function addSampleData(db:Row, today:string):Row {
  if(db.sampleDataVersion===1)return db;
  const site='hascol10';
  const prefix='SAMPLE-';
  const append=(key:string,rows:Row[])=>{
    db[key]??=[];
    for(const row of rows)if(!db[key].some((r:Row)=>r.id===row.id))db[key].push(row);
  };
  let active=db.shifts.find((s:Row)=>s.site===site&&s.status==='Open');
  if(!active){
    active={id:prefix+'SHIFT-OPEN',site,date:today,start:today+'T07:00',status:'Open',manager:'Nazar Khan',dips:{},notes:'Sample operating shift'};
    append('shifts',[active]);
  }
  const previous=new Date(active.date+'T12:00:00Z');
  previous.setUTCDate(previous.getUTCDate()-1);
  const date=previous.toISOString().slice(0,10);
  const closed={id:prefix+'SHIFT-CLOSED',site,date,start:date+'T07:00',end:active.date+'T07:00',status:'Closed',manager:'Nazar Khan',dips:{} as Row,notes:'Sample completed shift'};
  append('shifts',[closed]);
  const fuels=[
    {id:prefix+'PETROL',name:'Sample Petrol',code:'SPMG',price:260,qty:5000,requiredDip:1550,actualDip:1546},
    {id:prefix+'DIESEL',name:'Sample Diesel',code:'SHSD',price:275,qty:4000,requiredDip:1500,actualDip:1503}
  ];
  append('products',fuels.map(p=>({id:p.id,name:p.name,code:p.code,price:p.price,category:'Fuel',status:'Active'})));
  const cash=prefix+'CASH',bank=prefix+'BANK',customer=prefix+'CUSTOMER',oil=prefix+'OIL';
  append('accounts',[
    {id:cash,name:'Sample Station Cash',site,type:'Cash',opening:50000,status:'Active'},
    {id:bank,name:'Sample Bank Account',site,type:'Bank',bank:'Demo Bank',number:'DEMO-001',opening:100000,status:'Active'}
  ]);
  append('customers',[{id:customer,name:'Sample Transport Co.',contact:'Demo Customer',phone:'',site,limit:200000,opening:0,terms:30,status:'Active',vehicles:[{id:prefix+'VEHICLE',registration:'DEMO-101',type:'Truck',driver:'Demo Driver',phone:''}]}]);
  append('products',[{id:oil,name:'Sample Engine Oil',code:'SOIL-4L',brand:'Demo',pack:'4 L',price:6000,stock:17,stockBySite:{[site]:17},category:'Lubricant',status:'Active'}]);
  db.allocations??={};
  for(const [i,p] of fuels.entries()){
    const tank=prefix+'TANK-'+i,nozzle=prefix+'NOZZLE-'+i;
    const received=p.qty/p.requiredDip*p.actualDip;
    append('tanks',[{id:tank,name:'Sample '+(i?'Diesel':'Petrol')+' Tank',site,product:p.id,capacity:20000,opening:9000,status:'Active'}]);
    append('nozzles',[{id:nozzle,name:'Sample Nozzle '+(i+1),site,tank,product:p.id,opening:11000,status:'Active'}]);
    append('meters',[
      {id:prefix+'METER-CLOSED-'+i,site,shift:closed.id,date,nozzle,tank,product:p.id,opening:10000,closing:11000,testing:5,rate:p.price,final:true},
      {id:prefix+'METER-OPEN-'+i,site,shift:active.id,date:active.date,nozzle,tank,product:p.id,opening:11000,closing:11800,testing:5,rate:p.price,final:true}
    ]);
    closed.dips[tank]=9000;
    active.dips??={};active.dips[tank]=9000+received-795;
    append('receipts',[{id:prefix+'RECEIPT-'+i,kind:i?'Receive Diesel':'Receive Petrol',site,shift:active.id,date:active.date,businessDate:active.date,product:p.id,productName:p.name,tank,tankName:'Sample '+(i?'Diesel':'Petrol')+' Tank',vehicleNumber:'DEMO-TL-'+(i+1),orderRef:'DEMO-ORDER-'+i,invoiceNumber:'DEMO-INV-'+i,reference:'DEMO-DELIVERY-'+i,party:'Sample supplier',arrivalTime:'10:50',dipTime:'12:04',productQty:p.qty,orderQty:p.qty,requiredDip:p.requiredDip,actualDip:p.actualDip,dipDifference:p.actualDip-p.requiredDip,qty:received,shortageExcess:received-p.qty,status:'Posted'}]);
    for(const shift of [closed,active]){
      db.allocations[shift.id]??={};
      db.allocations[shift.id][p.id]={credit:100,card:150};
      append('transactions',[{id:prefix+'CREDIT-'+shift.id+'-'+i,site,shift:shift.id,date:shift.date,type:'Customer Credit Fuel Sale',customer,vehicle:prefix+'VEHICLE',meter:prefix+(shift===closed?'METER-CLOSED-':'METER-OPEN-')+i,party:'Sample Transport Co.',reference:'DEMO-CREDIT-'+shift.id+'-'+i,qty:100,rate:p.price,amount:100*p.price,status:'Posted'}]);
    }
  }
  append('receipts',[{id:prefix+'RECEIPT-OIL',kind:'Receive Lubricants',site,shift:closed.id,date,businessDate:date,product:oil,productName:'Sample Engine Oil',pack:'4 L',reference:'DEMO-OIL-DELIVERY',orderRef:'DEMO-OIL-ORDER',party:'Sample supplier',qty:20,status:'Posted'}]);
  append('sales',[
    {id:prefix+'SALE-CLOSED',site,shift:closed.id,date,product:oil,qty:1,rate:6000,account:cash,method:'Cash',status:'Posted'},
    {id:prefix+'SALE-OPEN',site,shift:active.id,date:active.date,product:oil,qty:2,rate:6000,account:cash,method:'Cash',status:'Posted'}
  ]);
  append('facilities',[{id:prefix+'FACILITY',name:'Sample Car Wash',type:'Car Wash',site,tenant:'Demo Tenant',rent:15000,start:date,end:'2027-12-31',due:5,status:'Occupied'}]);
  append('nfr',[{id:prefix+'NFR',site,shift:closed.id,date,facility:prefix+'FACILITY',period:date.slice(0,7),amount:15000,received:10000,account:bank,due:date,status:'Posted'}]);
  append('transactions',[
    {id:prefix+'EXPENSE-OPEN',site,shift:active.id,date:active.date,type:'Expense',party:'Sample electricity expense',amount:2500,account:cash,method:'Cash',reference:'DEMO-EXP-OPEN',status:'Posted'},
    {id:prefix+'EXPENSE-CLOSED',site,shift:closed.id,date,type:'Expense',party:'Sample cleaning expense',amount:1000,account:cash,method:'Cash',reference:'DEMO-EXP-CLOSED',status:'Posted'}
  ]);
  append('audit',[{id:prefix+'AUDIT',site,action:'Added linked sample station records',at:new Date().toLocaleString(),by:'PPMS'}]);
  db.sampleDataVersion=1;
  return db;
}
