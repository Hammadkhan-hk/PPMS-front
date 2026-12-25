import React, {useState} from 'react';
import {Eye,Plus} from 'lucide-react';
import {Row} from '@/lib/api/model';
import type {OpsProps} from './ShiftSales';
import {fuelKind,fuelReceiptAmounts} from '@/lib/api/operations';
import {formatDate} from '@/lib/utils';
import {Details,FormError,PageHeading} from '@/components/ui/Display';
import {Drawer} from '@/components/ui/Drawer';
import {PastDayNote} from './PastDayNote';
import {Select} from '@/components/ui/Select';

const fmt=(value:any)=>value==null?'—':Number(value).toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:3});
function fuelColumns(r:Row) {
  return {
    Date:formatDate(r.date),'Vehicle number':r.vehicleNumber||'—','Order number':r.orderRef||'—',
    'Invoice number':r.invoiceNumber||'—',Product:r.productName,
    'Product qty (L)':fmt(r.productQty),'TL arrival time':r.arrivalTime||'—','TL dip time':r.dipTime||'—',
    'TL required dip (mm)':fmt(r.requiredDip),'TL actual dip (mm)':fmt(r.actualDip),
    'Dip difference (mm)':fmt(r.dipDifference),'Actual received (L)':fmt(r.qty),
    'Order qty (L)':fmt(r.orderQty),'Shortage / excess (L)':fmt(r.shortageExcess)
  };
}

export function Receiving(props: OpsProps & {kind:string}) {
  const {db,site,kind}=props;
  const [editor,setEditor]=useState<Row|null>(null);
  const packs=kind==='Receive Lubricants';
  const records=db.receipts.filter((r:Row)=>r.kind===kind&&(site==='All Sites'||r.site===site)).sort((a:Row,b:Row)=>b.date.localeCompare(a.date));
  return <><PageHeading title={kind} note={packs?'Adds delivered packs to this site\'s stock.':'Adds delivered fuel to a tank, worked out from the tanker\'s dip.'}><button className="button primary" onClick={()=>setEditor({})}><Plus size={16}/>Record receipt</button></PageHeading>
    <section className="panel"><div className="panel-head"><div><h2>Receipt history</h2></div></div><div className="table-scroll"><table><thead><tr>{(packs?['Delivery reference','Receiving date','Site','Supplier','Product','Pack size','Received','Status','']: [...Object.keys(fuelColumns({})),'Site','Tank','Status','']).map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{records.map((r:Row)=><tr key={r.id}>{!packs?<>{Object.entries(fuelColumns(r)).map(([label,value])=><td key={label}>{value}</td>)}<td>{r.site}</td><td>{r.tankName}</td><td>{r.status}</td></>:<><td><strong>{r.reference}</strong></td><td>{formatDate(r.date)}</td><td>{r.site}</td><td>{r.party}</td><td>{r.productName}</td><td>{r.pack}</td><td>{r.qty} packs</td><td>{r.status}</td></>}<td><button className="icon-button" aria-label={'View receipt '+(r.reference||r.invoiceNumber||r.date)} onClick={()=>setEditor(r)}><Eye size={16}/></button></td></tr>)}</tbody></table></div>{!records.length&&<div className="empty">No deliveries recorded yet.</div>}</section>
    {editor&&<ReceiptDrawer {...props} record={editor} close={()=>setEditor(null)}/>}</>;
}
function ReceiptDrawer({db,site,sites,kind,record,close,save,notify}:OpsProps & {kind:string;record:Row;close:()=>void}) {
  const [id]=useState(()=>crypto.randomUUID());
  const [station,setStation]=useState(site==='All Sites'?sites[0]||'':site);
  const [product,setProduct]=useState('');
  const [error,setError]=useState('');
  const [saving,setSaving]=useState(false);
  const [measurements,setMeasurements]=useState<Row>({});
  const amounts=['productQty','requiredDip','actualDip','orderQty'].every(k=>measurements[k]) ? fuelReceiptAmounts(Number(measurements.productQty),Number(measurements.requiredDip),Number(measurements.actualDip),Number(measurements.orderQty)) : null;
  const quantityField=(label:string,name:string,min:number)=><label className="field">{label}<input name={name} type="number" required min={min} step="any" value={measurements[name]??''} onChange={e=>setMeasurements({...measurements,[name]:e.target.value})}/></label>;

  const packs=kind==='Receive Lubricants';
  const products=db.products.filter((p:Row)=>p.status==='Active' && fuelKind(p)===kind);
  const tanks=db.tanks.filter((t:Row)=>t.site===station && t.product===product && t.status!=='Inactive');
  const shift=db.shifts.find((s:Row)=>s.site===station && s.status==='Open');
  async function submit(e:React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if(saving)return;
    const entered=Object.fromEntries(new FormData(e.currentTarget));
    setSaving(true);setError('');
    try {
      await save('Receipt',{newId:id,site:station,product,...entered});
      notify('Receipt saved and stock updated');close();
    }catch(err){setError((err as Error).message);setSaving(false)}
  }
  return <Drawer title={record.id?'Receipt details':kind} closeOnOutsideClick={!!record.id} onClose={close}>
    {record.id?<div className="drawer-body"><Details items={Object.entries({...(!packs?fuelColumns(record):{}),'Delivery reference':record.reference||'—','Order reference':record.orderRef||'—',Supplier:record.party||'—',Site:record.site,'Receiving date':formatDate(record.date),'Operating shift':formatDate(db.shifts.find((x:Row)=>x.id===record.shift)?.date),Product:record.productName,[packs?'Pack size':'Destination tank']:packs?record.pack:record.tankName,Received:record.qty+(packs?' packs':' L'),Status:record.status})}/></div>:
    <form onSubmit={submit}><div className="drawer-body"><PastDayNote db={db} shift={shift}/><label className="field">Site<Select value={station} onChange={setStation} options={site==='All Sites'?sites:[site]}/></label><p className="helper">{shift?'Goes into the open shift for '+formatDate(shift.date)+'.':'Open a shift for this site before receiving stock.'}</p>
    <label className="field">{packs?'Supplier':'Supplier (optional)'}<input name="party" required={packs}/></label><label className="field">{packs?'Delivery reference':'Delivery reference (optional)'}<input name="reference" required={packs}/></label><label className="field">{packs?'Order reference (optional)':'Order number'}<input name="orderRef" required={!packs}/></label>
    {!packs&&<><label className="field">Vehicle number<input name="vehicleNumber" required/></label><label className="field">Invoice number<input name="invoiceNumber" required/></label></>}
    <label className="field">Receiving date<input key={shift?.id} type="date" name="date" required min={shift?.date} max={shift?.date} defaultValue={shift?.date}/></label>
    <label className="field">Product<Select required value={product} onChange={setProduct} placeholder="Choose a product" options={products.map((p:Row)=>({id:p.id,name:p.name,note:packs?p.pack:undefined}))}/></label>
    {!packs&&<label className="field">Destination tank<Select key={station+product} name="tank" required placeholder="Choose a tank" options={tanks.map((t:Row)=>({id:t.id,name:t.name}))}/>{product&&!tanks.length&&<small className="helper">No tank at this site holds this fuel.</small>}</label>}
    {packs?<label className="field">Packs received<input name="qty" type="number" required min={1} step={1}/></label>:<>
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
    </dl><p>A minus figure means the delivery was short.</p></div></>}
    <FormError>{error}</FormError></div><div className="drawer-footer"><button type="button" className="button" onClick={close}>Cancel</button><button className="button primary" disabled={saving||!shift||(!packs&&!amounts)}>{saving?'Saving…':'Save receipt'}</button></div></form>}</Drawer>;
}
