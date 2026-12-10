import React, { useEffect, useRef, useState } from 'react';
import { Droplets, Eye, Pencil, Plus, Trash2, X } from 'lucide-react';
import {receivedLitres} from '@/lib/api/operations';
import { Row } from '@/lib/api/model';

type Props = {
  db: Row;
  site: string;
  sites: string[];
  save: (next: Row, action: string) => void;
  notify: (message: string) => void;
};
type Editor = { mode: 'create' | 'edit' | 'view' | 'delete'; tank?: Row };

function hasTankRecords(db: Row, id: string) {
  return db.nozzles.some((r: Row) => r.tank === id)
    || db.meters.some((r: Row) => r.tank === id)
    || (db.receipts || []).some((r: Row) => r.tank === id)
    || db.transactions.some((r: Row) => r.tank === id)
    || db.shifts.some((r: Row) => Object.hasOwn(r.dips || {}, id));
}

function TankDialog({ db, site, sites, save, notify, editor, close }: Props & {editor: Editor; close: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState('');
  const { tank, mode } = editor;
  const usesDrawer = mode !== 'delete';
  const locked = !!tank && hasTankRecords(db, tank.id);
  const fuels = db.products.filter((p: Row) => p.category === 'Fuel' && (p.status === 'Active' || tank?.product === p.id));
  const title = {create: 'Add tank', edit: 'Edit tank', view: 'Tank details', delete: 'Delete tank'}[mode];
  const productName = db.products.find((p: Row) => p.id === tank?.product)?.name;
  useEffect(() => { dialog.current?.showModal(); }, []);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const next = structuredClone(db);
    if (mode === 'delete' && tank) {
      if (hasTankRecords(db, tank.id)) return setError('This tank is used by a nozzle or an operational record.');
      next.tanks = next.tanks.filter((t: Row) => t.id !== tank.id);
      save(next, 'Deleted tank ' + tank.name + ' · ' + tank.id);
      notify('Tank deleted');
    } else {
      const name = String(fields.get('name') || '').trim();
      const station = locked ? tank!.site : String(fields.get('site'));
      const product = locked ? tank!.product : String(fields.get('product'));
      const capacity = Number(fields.get('capacity'));
      const opening = locked ? tank!.opening : Number(fields.get('opening'));
      if (!name) return setError('Enter a tank name.');
      if (!sites.includes(station) || !fuels.some((p: Row) => p.id === product)) return setError('Select a site and fuel product.');
      if (!Number.isFinite(capacity) || capacity <= 0 || !Number.isFinite(opening) || opening < 0 || opening > capacity) return setError('Capacity must be positive and opening stock must fit within it.');
      if (db.tanks.some((t: Row) => t.id !== tank?.id && t.site === station && t.name.trim().toLowerCase() === name.toLowerCase())) return setError('This site already has a tank with that name.');
      if (locked && capacity < tank!.capacity) {
        const relevant = db.shifts.find((s: Row) => s.site === station && s.status === 'Open') || db.shifts.find((s: Row) => s.site === station);
        const received = receivedLitres(db, tank!.id, relevant?.id);
        const sold = db.meters.filter((m: Row) => m.tank === tank!.id && m.shift === relevant?.id).reduce((n: number,m: Row) => n + m.closing - m.opening - m.testing, 0);
        if (capacity < Math.max(opening + received - sold, relevant?.dips?.[tank!.id] || 0)) return setError('Capacity must cover the recorded stock in this tank.');
      }
      const record = { ...tank, id: tank?.id || 'T-' + crypto.randomUUID(), name, site: station, organizationId: tank?.organizationId||db.activeOrganizationId||db.settings.find((setting:Row)=>setting.site===station)?.organizationId, product, capacity, opening };
      if (tank) next.tanks = next.tanks.map((t: Row) => t.id === tank.id ? record : t);
      else next.tanks.push(record);
      save(next, (tank ? 'Edited tank ' : 'Created tank ') + name + ' · ' + record.id);
      notify(tank ? 'Tank updated' : 'Tank created');
    }
    close();
  }

  return <dialog ref={dialog} className={usesDrawer ? "drawer tank-form-drawer" : "tank-dialog"} aria-labelledby="tank-dialog-title" onCancel={close}>
    <div className="drawer-head"><div>{usesDrawer && <span className="eyebrow">PPMS WORKSPACE</span>}<h2 id="tank-dialog-title">{title}</h2></div><button aria-label="Close dialog" className="icon-button" onClick={close}><X size={18}/></button></div>
    {mode === 'view' && tank ? <div className="drawer-body"><dl>
      {Object.entries({'Tank name': tank.name, Site: tank.site, Fuel: productName, 'Capacity (L)': tank.capacity.toLocaleString(), 'Opening stock (L)': tank.opening.toLocaleString(), 'Linked nozzles': db.nozzles.filter((n: Row) => n.tank === tank.id).map((n: Row) => n.name).join(', ') || 'None'}).map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl></div> : <form onSubmit={submit}><div className="drawer-body">
      {mode === 'delete' ? <p>{locked ? 'This tank is linked to a nozzle or operational history. Its record must be kept.' : 'Delete ' + tank?.name + ' from ' + tank?.site + '?'}</p> : <>
        <label className="field">Tank name<input name="name" required autoFocus defaultValue={tank?.name} maxLength={100}/></label>
        <label className="field">Site<select name="site" required defaultValue={tank?.site || (site === 'All Sites' ? sites[0] : site)}>{sites.map(s => <option key={s} disabled={locked && s !== tank?.site}>{s}</option>)}</select></label>
        <label className="field">Fuel product<select name="product" required defaultValue={tank?.product || ''}><option value="" disabled>Select fuel</option>{fuels.map((p: Row) => <option key={p.id} value={p.id} disabled={locked && p.id !== tank?.product}>{p.name}</option>)}</select></label>
        <label className="field">Capacity (L)<input name="capacity" type="number" required min="0.001" step="any" defaultValue={tank?.capacity}/></label>
        <label className="field">Opening stock (L)<input name="opening" type="number" required disabled={locked} min="0" step="any" defaultValue={tank?.opening ?? 0}/></label>
        {locked && <p className="helper">Linked records use this site, fuel, and opening stock. You can edit the tank name and capacity.</p>}
      </>}
      {error && <p role="alert" className="form-error">{error}</p>}
    </div><div className="drawer-footer"><button className="button" type="button" onClick={close}>Cancel</button>
      <button className="button primary" disabled={mode === 'delete' && locked}>{mode === 'delete' ? 'Delete tank' : 'Save tank'}</button>
    </div></form>}
  </dialog>;
}

export default function Tanks(props: Props) {
  const { db, site } = props;
  const [editor, setEditor] = useState<Editor | null>(null);
  const tanks = db.tanks.filter((tank: Row) => site === 'All Sites' || tank.site === site);
  return <>
    <div className="page-heading"><h1>Tanks</h1><button className="button primary" onClick={() => setEditor({mode:'create'})}><Plus size={16}/>Add tank</button></div>
    <section className="panel"><div className="table-scroll"><table><thead><tr>{['Tank','Site','Fuel product','Capacity (L)','Opening stock (L)','Actions'].map(title => <th key={title}>{title}</th>)}</tr></thead><tbody>
      {tanks.map((tank: Row) => <tr key={tank.id}><td><div className="station-cell"><span className="station-icon"><Droplets size={18}/></span><strong>{tank.name}</strong></div></td>
        <td>{tank.site}</td><td>{db.products.find((p: Row) => p.id === tank.product)?.name}</td><td>{tank.capacity.toLocaleString()}</td><td>{tank.opening.toLocaleString()}</td>
        <td><div className="row-actions">{([['view',Eye],['edit',Pencil],['delete',Trash2]] as const).map(([mode,Icon]) => <button key={mode} title={mode + ' tank'} aria-label={mode + ' ' + tank.name + ' at ' + tank.site} onClick={() => setEditor({mode,tank})}><Icon size={16}/></button>)}</div></td>
      </tr>)}
      {!tanks.length && <tr><td colSpan={6}>No tanks at this site. Add a tank to link a nozzle.</td></tr>}
    </tbody></table></div></section>
    {editor && <TankDialog {...props} editor={editor} close={() => setEditor(null)}/>}
  </>;
}
