import React, {useState,useRef,useEffect} from 'react';
import {Eye,Plus,X} from 'lucide-react';
import {Row,sites} from './model';
import type {OpsProps} from './ShiftSales';
import {fuelKind,postReceipt} from './operations';

export default function Receiving(props: OpsProps & {kind:string}) {
  const {db,site,kind}=props;
  const [editor,setEditor]=useState<Row|null>(null);
  const packs=kind==='Receive Lubricants';
  const legacy=db.transactions.filter((r:Row)=>r.type==='Fuel Stock Receipt').map((r:Row)=>{
    const tank=db.tanks.find((t:Row)=>t.id===r.tank);
    const product=db.products.find((p:Row)=>p.id===(r.product||tank?.product));
    return {...r,kind:product && fuelKind(product),productName:product?.name,tankName:tank?.name};
  });
  const records=[...(db.receipts||[]),...legacy].filter(r=>r.kind===kind&&(site==='All Sites'||r.site===site)).sort((a,b)=>b.date.localeCompare(a.date));
  return <><div className="page-heading"><div><h1>{kind}</h1><p>{packs?'Receive delivered packs into lubricant stock.':'Receive delivered litres into a station tank.'}</p></div><button className="button primary" onClick={()=>setEditor({})}><Plus size={16}/>Record receipt</button></div>
    <section className="panel"><div className="panel-head"><h2>Receipt history</h2></div><div className="table-scroll"><table><thead><tr>{['Delivery reference','Receiving date','Site','Supplier','Product',packs?'Pack size':'Tank','Received','Status',''].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{records.map(r=><tr key={r.id}><td><strong>{r.reference||r.id}</strong></td><td>{r.date}</td><td>{r.site}</td><td>{r.party}</td><td>{r.productName}</td><td>{packs?r.pack:r.tankName}</td><td>{r.qty} {packs?'packs':'L'}</td><td>{r.status}</td><td><button className="icon-button" aria-label={'View receipt '+(r.reference||r.id)} onClick={()=>setEditor(r)}><Eye size={16}/></button></td></tr>)}</tbody></table></div>{!records.length&&<div className="empty">No receipts recorded for this selection.</div>}</section>
    {editor&&<ReceiptDrawer {...props} record={editor} close={()=>setEditor(null)}/>}</>;
}
function ReceiptDrawer({db,site,kind,record,close,save,notify}:OpsProps & {kind:string;record:Row;close:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null);
  const [id]=useState(()=>crypto.randomUUID());
  const [station,setStation]=useState(site==='All Sites'?sites[0]:site);
  const [product,setProduct]=useState('');
  const [error,setError]=useState('');
  const packs=kind==='Receive Lubricants';
  const products=db.products.filter((p:Row)=>p.status==='Active' && fuelKind(p)===kind);
  const tanks=db.tanks.filter((t:Row)=>t.site===station && t.product===product);
  const shift=db.shifts.find((s:Row)=>s.site===station && s.status==='Open');
  useEffect(()=>{const d=ref.current!;d.showModal();return ()=>d.close()},[]);
  function submit(e:React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f=new FormData(e.currentTarget);
    try {
      const next=postReceipt(db,{id,kind,site:station,product,tank:f.get('tank')||'',reference:String(f.get('reference')).trim(),orderRef:String(f.get('orderRef')).trim(),party:String(f.get('party')).trim(),date:f.get('date'),qty:Number(f.get('qty'))});
      save(next,'Received '+kind.replace('Receive ','')+' · '+String(f.get('reference')));notify('Receipt posted and stock updated');close();
    }catch(err){setError((err as Error).message)}
  }
  const date=new Date();
  date.setMinutes(date.getMinutes()-date.getTimezoneOffset());
  return <dialog ref={ref} className="drawer tank-form-drawer" aria-labelledby="receipt-title" onCancel={close}><div className="drawer-head"><h2 id="receipt-title">{record.id?'Receipt details':kind}</h2><button className="icon-button" aria-label="Close dialog" onClick={close}><X size={18}/></button></div>
    {record.id?<div className="drawer-body"><dl>{Object.entries({'Delivery reference':record.reference||record.id,'Order reference':record.orderRef||'—',Supplier:record.party,Site:record.site,'Receiving date':record.date,'Operating shift':record.shift,Product:record.productName,[packs?'Pack size':'Destination tank']:packs?record.pack:record.tankName,Received:record.qty+(packs?' packs':' L'),Status:record.status}).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></div>:
    <form onSubmit={submit}><div className="drawer-body"><label className="field">Site<select value={station} onChange={e=>setStation(e.target.value)}>{(site==='All Sites'?sites:[site]).map(s=><option key={s}>{s}</option>)}</select></label><p className="helper">{shift?'Operating shift · '+shift.date+' · '+shift.id:'Open a shift for this site to post a receipt.'}</p>
    <label className="field">Supplier<input name="party" required/></label><label className="field">Delivery reference<input name="reference" required/></label><label className="field">Order reference (optional)<input name="orderRef"/></label>
    <label className="field">Receiving date<input type="date" name="date" required defaultValue={date.toISOString().slice(0,10)}/></label>
    <label className="field">Product<select required value={product} onChange={e=>setProduct(e.target.value)}><option value="">Select product</option>{products.map((p:Row)=><option key={p.id} value={p.id}>{p.name}{packs?' · '+p.pack:''}</option>)}</select></label>
    {!packs&&<label className="field">Destination tank<select key={station+product} name="tank" required defaultValue=""><option value="">Select tank</option>{tanks.map((t:Row)=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
    <label className="field">{packs?'Packs':'Litres'} received<input name="qty" type="number" required min={packs?1:0.001} step={packs?1:0.001}/></label>
    {error&&<p role="alert" className="form-error">{error}</p>}</div><div className="drawer-footer"><button type="button" className="button" onClick={close}>Cancel</button><button className="button primary" disabled={!shift}>Post receipt</button></div></form>}</dialog>;
}
