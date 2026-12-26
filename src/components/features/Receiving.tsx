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
import { signed, t } from '@/lib/i18n';

const fmt=(value:any)=>value==null?'—':signed(Number(value).toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:3}));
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
  return <><PageHeading title={kind} note={packs ? t('Adds delivered packs to this site\'s stock.') : t('Adds delivered fuel to a tank, worked out from the tanker\'s dip.')}><button className="button primary" onClick={()=>setEditor({})}><Plus size={16}/>{t('Record receipt')}</button></PageHeading>
    <section className="panel"><div className="panel-head"><div><h2>{t('Receipt history')}</h2></div></div><div className="table-scroll"><table><thead><tr>{(packs?['Delivery reference','Receiving date','Site','Supplier','Product','Pack size','Received','Status','']: [...Object.keys(fuelColumns({})),'Site','Tank','Status','']).map(h=><th key={h}>{t(h)}</th>)}</tr></thead><tbody>{records.map((r:Row)=><tr key={r.id}>{!packs?<>{Object.entries(fuelColumns(r)).map(([label,value])=><td key={label}>{value}</td>)}<td>{r.site}</td><td>{r.tankName}</td><td>{t(r.status)}</td></>:<><td><strong>{r.reference}</strong></td><td>{formatDate(r.date)}</td><td>{r.site}</td><td>{r.party}</td><td>{r.productName}</td><td>{r.pack}</td><td>{t('{0} packs', r.qty)}</td><td>{t(r.status)}</td></>}<td><button className="icon-button" aria-label={t('View receipt {0}', (r.reference||r.invoiceNumber||r.date))} onClick={()=>setEditor(r)}><Eye size={16}/></button></td></tr>)}</tbody></table></div>{!records.length&&<div className="empty">{t('No deliveries recorded yet.')}</div>}</section>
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
  const quantityField=(label:string,name:string,min:number)=><label className="field">{t(label)}<input name={name} type="number" required min={min} step="any" value={measurements[name]??''} onChange={e=>setMeasurements({...measurements,[name]:e.target.value})}/></label>;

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
      notify(t('Receipt saved and stock updated'));close();
    }catch(err){setError((err as Error).message);setSaving(false)}
  }
  return <Drawer title={record.id ? t('Receipt details') : kind} closeOnOutsideClick={!!record.id} onClose={close}>
    {record.id?<div className="drawer-body"><Details items={Object.entries({...(!packs?fuelColumns(record):{}),'Delivery reference':record.reference||'—','Order reference':record.orderRef||'—',Supplier:record.party||'—',Site:record.site,'Receiving date':formatDate(record.date),'Operating shift':formatDate(db.shifts.find((x:Row)=>x.id===record.shift)?.date),Product:record.productName,[packs?'Pack size':'Destination tank']:packs?record.pack:record.tankName,Received:t(packs?'{0} packs':'{0} L', record.qty),Status:t(record.status)})}/></div>:
    <form onSubmit={submit}><div className="drawer-body"><PastDayNote db={db} shift={shift}/><label className="field">{t('Site')}<Select value={station} onChange={setStation} options={site==='All Sites'?sites:[site]}/></label><p className="helper">{shift ? t('Goes into the open shift for {0}.', formatDate(shift.date)) : t('Open a shift for this site before receiving stock.')}</p>
    <label className="field">{packs ? t('Supplier') : t('Supplier (optional)')}<input name="party" required={packs}/></label><label className="field">{packs ? t('Delivery reference') : t('Delivery reference (optional)')}<input name="reference" required={packs}/></label><label className="field">{packs ? t('Order reference (optional)') : t('Order number')}<input name="orderRef" required={!packs}/></label>
    {!packs&&<><label className="field">{t('Vehicle number')}<input name="vehicleNumber" required/></label><label className="field">{t('Invoice number')}<input name="invoiceNumber" required/></label></>}
    <label className="field">{t('Receiving date')}<input key={shift?.id} type="date" name="date" required min={shift?.date} max={shift?.date} defaultValue={shift?.date}/></label>
    <label className="field">{t('Product')}<Select required value={product} onChange={setProduct} placeholder="Choose a product" options={products.map((p:Row)=>({id:p.id,name:p.name,note:packs?p.pack:undefined}))}/></label>
    {!packs&&<label className="field">{t('Destination tank')}<Select key={station+product} name="tank" required placeholder="Choose a tank" options={tanks.map((tank:Row)=>({id:tank.id,name:tank.name}))}/>{product&&!tanks.length&&<small className="helper">{t('No tank at this site holds this fuel.')}</small>}</label>}
    {packs?<label className="field">{t('Packs received')}<input name="qty" type="number" required min={1} step={1}/></label>:<>
    {quantityField('Product quantity (L)','productQty',0.001)}
    <label className="field">{t('TL arrival time')}<input name="arrivalTime" type="time" required/></label>
    <label className="field">{t('TL dip time')}<input name="dipTime" type="time" required/></label>
    {quantityField('TL required dip (mm)','requiredDip',0.001)}
    {quantityField('TL actual dip (mm)','actualDip',0)}
    {quantityField('Order quantity (L)','orderQty',0.001)}
    <div className="form-summary" aria-live="polite"><dl>
      <div><dt>{t('Dip difference (mm)')}</dt><dd>{fmt(amounts?.dipDifference)}</dd></div>
      <div><dt>{t('Actual received (L)')}</dt><dd>{fmt(amounts?.qty)}</dd></div>
      <div><dt>{t('Shortage / excess (L)')}</dt><dd>{fmt(amounts?.shortageExcess)}</dd></div>
    </dl><p>{t('A minus figure means the delivery was short.')}</p></div></>}
    <FormError>{error}</FormError></div><div className="drawer-footer"><button type="button" className="button" onClick={close}>{t('Cancel')}</button><button className="button primary" disabled={saving||!shift||(!packs&&!amounts)}>{saving ? t('Saving…') : t('Save receipt')}</button></div></form>}</Drawer>;
}
