import React, {useState,useRef,useEffect} from 'react';
import {Eye,Plus,X} from 'lucide-react';
import {Row,sites} from './model';
import type {OpsProps} from './ShiftSales';
import {fuelKind,postReceipt,fuelReceiptAmounts} from './operations';


const fmt=(value:any)=>value==null?'—':Number(value).toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2});
function fuelColumns(r:Row) {
  return {
    Date:r.date,'Vehicle number':r.vehicleNumber||'—','Order number':r.orderRef||'—',
    'Invoice number':r.invoiceNumber||'—',Product:r.productName,
    'Product qty (L)':fmt(r.productQty),'TL arrival time':r.arrivalTime||'—','TL dip time':r.dipTime||'—',
    'TL required dip (mm)':fmt(r.requiredDip),'TL actual dip (mm)':fmt(r.actualDip),
    'Dip difference (mm)':fmt(r.dipDifference),'Actual received (L)':fmt(r.qty),
    'Order qty (L)':fmt(r.orderQty),'Shortage / excess (L)':fmt(r.shortageExcess)
  };
}

const demoReceipts = [
  {id:'DEMO-PETROL-001',kind:'Receive Petrol',productName:'Petrol',vehicleNumber:'DEMO-101',productQty:10000,requiredDip:1550,actualDip:1546,orderQty:10000},
  {id:'DEMO-DIESEL-001',kind:'Receive Diesel',productName:'High-Speed Diesel',vehicleNumber:'DEMO-202',productQty:10000,requiredDip:1500,actualDip:1503,orderQty:10000}
].map(r=>({...r,...fuelReceiptAmounts(r.productQty,r.requiredDip,r.actualDip,r.orderQty),
  date:'2026-11-22',site:sites[0],orderRef:r.id+'-ORDER',invoiceNumber:r.id+'-INV',
  arrivalTime:'10:50',dipTime:'12:04',party:'Demo supplier',reference:r.id,
  tankName:'Demo tank',status:'Demo',shift:'—'
}));

export default function Receiving(props: OpsProps & {kind:string}) {
  const {db,site,kind}=props;
  const [editor,setEditor]=useState<Row|null>(null);
  const packs=kind==='Receive Lubricants';
  const legacy=db.transactions.filter((r:Row)=>r.type==='Fuel Stock Receipt').map((r:Row)=>{
    const tank=db.tanks.find((t:Row)=>t.id===r.tank);
    const product=db.products.find((p:Row)=>p.id===(r.product||tank?.product));
    return {...r,kind:product && fuelKind(product),productName:product?.name,tankName:tank?.name};
  });
  const records=[...(db.receipts||[]),...legacy,...demoReceipts].filter(r=>r.kind===kind&&(site==='All Sites'||r.site===site)).sort((a,b)=>b.date.localeCompare(a.date));
  return <><div className="page-heading"><div><h1>{kind}</h1><p>{packs?'Receive delivered packs into lubricant stock.':'Receive delivered litres into a station tank.'}</p></div><button className="button primary" onClick={()=>setEditor({})}><Plus size={16}/>Record receipt</button></div>
    <section className="panel"><div className="panel-head"><div><h2>Receipt history</h2>{!packs&&<p>Demo rows illustrate the calculations and are excluded from stock totals.</p>}</div></div><div className="table-scroll"><table><thead><tr>{(packs?['Delivery reference','Receiving date','Site','Supplier','Product',packs?'Pack size':'Tank','Received','Status','']: [...Object.keys(fuelColumns({})),'Site','Tank','Status','']).map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{records.map(r=><tr key={r.id}>{!packs?<>{Object.entries(fuelColumns(r)).map(([label,value])=><td key={label}>{value}</td>)}<td>{r.site}</td><td>{r.tankName}</td><td>{r.status}</td></>:<><td><strong>{r.reference||r.id}</strong></td><td>{r.date}</td><td>{r.site}</td><td>{r.party}</td><td>{r.productName}</td><td>{packs?r.pack:r.tankName}</td><td>{r.qty} {packs?'packs':'L'}</td><td>{r.status}</td></>}<td><button className="icon-button" aria-label={'View receipt '+(r.reference||r.id)} onClick={()=>setEditor(r)}><Eye size={16}/></button></td></tr>)}</tbody></table></div>{!records.length&&<div className="empty">No receipts recorded for this selection.</div>}</section>
    {editor&&<ReceiptDrawer {...props} record={editor} close={()=>setEditor(null)}/>}</>;
}
function ReceiptDrawer({db,site,kind,record,close,save,notify}:OpsProps & {kind:string;record:Row;close:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null);
  const [id]=useState(()=>crypto.randomUUID());
  const [station,setStation]=useState(site==='All Sites'?sites[0]:site);
  const [product,setProduct]=useState('');
  const [error,setError]=useState('');
  const [measurements,setMeasurements]=useState<Row>({});
  let amounts:Row|null=null;
  try {
    if (['productQty','requiredDip','actualDip','orderQty'].every(k=>measurements[k]!==undefined&&measurements[k]!=='')) {
      amounts=fuelReceiptAmounts(Number(measurements.productQty),Number(measurements.requiredDip),Number(measurements.actualDip),Number(measurements.orderQty));
    }
  } catch {}
  const quantityField=(label:string,name:string,min:number)=><label className="field">{label}<input name={name} type="number" required min={min} step="any" value={measurements[name]??''} onChange={e=>setMeasurements({...measurements,[name]:e.target.value})}/></label>;

  const packs=kind==='Receive Lubricants';
  const products=db.products.filter((p:Row)=>p.status==='Active' && fuelKind(p)===kind);
  const tanks=db.tanks.filter((t:Row)=>t.site===station && t.product===product);
  const shift=db.shifts.find((s:Row)=>s.site===station && s.status==='Open');
  useEffect(()=>{const d=ref.current!;d.showModal();return ()=>d.close()},[]);
  function submit(e:React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f=new FormData(e.currentTarget);
    try {
      const next=postReceipt(db,{id,kind,site:station,product,tank:f.get('tank')||'',reference:String(f.get('reference')).trim(),orderRef:String(f.get('orderRef')).trim(),party:String(f.get('party')).trim(),date:f.get('date'),qty:Number(f.get('qty')),...(!packs?{
        vehicleNumber:String(f.get('vehicleNumber')).trim(),invoiceNumber:String(f.get('invoiceNumber')).trim(),
        arrivalTime:f.get('arrivalTime'),dipTime:f.get('dipTime'),
        productQty:Number(f.get('productQty')),requiredDip:Number(f.get('requiredDip')),actualDip:Number(f.get('actualDip')),orderQty:Number(f.get('orderQty'))
      }:{})});
      save(next,'Received '+kind.replace('Receive ','')+' · '+(String(f.get('reference')).trim()||id));notify('Receipt posted and stock updated');close();
    }catch(err){setError((err as Error).message)}
  }
  const date=new Date();
  date.setMinutes(date.getMinutes()-date.getTimezoneOffset());
  return <dialog ref={ref} className="drawer tank-form-drawer" aria-labelledby="receipt-title" onCancel={close}><div className="drawer-head"><h2 id="receipt-title">{record.id?'Receipt details':kind}</h2><button className="icon-button" aria-label="Close dialog" onClick={close}><X size={18}/></button></div>
    {record.id?<div className="drawer-body"><dl>{Object.entries({...(!packs?fuelColumns(record):{}),'Delivery reference':record.reference||record.id,'Order reference':record.orderRef||'—',Supplier:record.party||'—',Site:record.site,'Receiving date':record.date,'Operating shift':record.shift,Product:record.productName,[packs?'Pack size':'Destination tank']:packs?record.pack:record.tankName,Received:record.qty+(packs?' packs':' L'),Status:record.status}).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></div>:
    <form onSubmit={submit}><div className="drawer-body"><label className="field">Site<select value={station} onChange={e=>setStation(e.target.value)}>{(site==='All Sites'?sites:[site]).map(s=><option key={s}>{s}</option>)}</select></label><p className="helper">{shift?'Operating shift · '+shift.date+' · '+shift.id:'Open a shift for this site to post a receipt.'}</p>
    <label className="field">{packs?'Supplier':'Supplier (optional)'}<input name="party" required={packs}/></label><label className="field">{packs?'Delivery reference':'Delivery reference (optional)'}<input name="reference" required={packs}/></label><label className="field">{packs?'Order reference (optional)':'Order number'}<input name="orderRef" required={!packs}/></label>
    {!packs&&<><label className="field">Vehicle number<input name="vehicleNumber" required/></label><label className="field">Invoice number<input name="invoiceNumber" required/></label></>}
    <label className="field">Receiving date<input type="date" name="date" required defaultValue={date.toISOString().slice(0,10)}/></label>
    <label className="field">Product<select required value={product} onChange={e=>setProduct(e.target.value)}><option value="">Select product</option>{products.map((p:Row)=><option key={p.id} value={p.id}>{p.name}{packs?' · '+p.pack:''}</option>)}</select></label>
    {!packs&&<label className="field">Destination tank<select key={station+product} name="tank" required defaultValue=""><option value="">Select tank</option>{tanks.map((t:Row)=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
    {packs?<label className="field">{packs?'Packs':'Litres'} received<input name="qty" type="number" required min={packs?1:0.001} step={packs?1:0.001}/></label>:<>
    {quantityField('Product quantity (L)','productQty',0.001)}
    <label className="field">TL arrival time<input name="arrivalTime" type="time" required/></label>
    <label className="field">TL dip time<input name="dipTime" type="time" required/></label>
    {quantityField('TL required dip (mm)','requiredDip',0.001)}
    {quantityField('TL actual dip (mm)','actualDip',0)}
    {quantityField('Order quantity (L)','orderQty',0.001)}
    <div className="form-summary" aria-live="polite"><dl>
      <div><dt>Dip difference (mm)</dt><dd>{fmt(amounts?.dipDifference)}</dd></div>
      <div><dt>Actual received (L)</dt><dd>{fmt(amounts?.qty)}</dd></div>
      <div><dt>Shortage / excess (L)</dt><dd>{fmt(amounts?.shortageExcess)}</dd></div>
    </dl><p>Negative values indicate shortage. Positive values indicate excess.</p></div></>}
    {error&&<p role="alert" className="form-error">{error}</p>}</div><div className="drawer-footer"><button type="button" className="button" onClick={close}>Cancel</button><button className="button primary" disabled={!shift||(!packs&&!amounts)}>Post receipt</button></div></form>}</dialog>;
}
