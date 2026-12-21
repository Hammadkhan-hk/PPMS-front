import React, { useState } from 'react';
import { Droplets, Eye, Pencil, Plus, Power, Trash2 } from 'lucide-react';
import { hasHistory } from '@/lib/api/manager';
import { tankLevels } from '@/lib/api/operations';
import { Badge, Details, FormError, PageHeading } from '@/components/ui/Display';
import { Drawer } from '@/components/ui/Drawer';
import type { OpsProps } from './ShiftSales';
import { Row } from '@/lib/api/model';

type Editor = { mode: 'create' | 'edit' | 'view' | 'delete'; tank?: Row };

function TankDialog({ db, site, sites, save, notify, editor, close }: OpsProps & {editor: Editor; close: () => void}) {
  const [error, setError] = useState('');
  const { tank, mode } = editor;
  const locked = !!tank && hasHistory(db, tank.id);
  const fuels = db.products.filter((p: Row) => p.category === 'Fuel' && (p.status === 'Active' || tank?.product === p.id));
  const title = {create: 'Add tank', edit: 'Edit tank', view: 'Tank details', delete: 'Delete tank'}[mode];
  const productName = db.products.find((p: Row) => p.id === tank?.product)?.name;

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const next = structuredClone(db);
    try {
    if (mode === 'delete' && tank) {
      if (hasHistory(db, tank.id)) return setError('This tank has a nozzle or past records linked to it.');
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
      if (!Number.isFinite(capacity) || capacity <= 0 || !Number.isFinite(opening) || opening < 0 || opening > capacity) return setError('Enter a capacity above zero, and an opening stock that fits in the tank.');
      if (db.tanks.some((t: Row) => t.id !== tank?.id && t.site === station && t.name.trim().toLowerCase() === name.toLowerCase())) return setError('This site already has a tank with that name.');
      if (locked && capacity < tank!.capacity) {
        const { expected, physical } = tankLevels(db, tank!);
        if (capacity < Math.max(expected, physical || 0)) return setError('The tank holds more fuel than this. Enter a larger capacity.');
      }
      const record = { ...tank, id: tank?.id || 'T-' + crypto.randomUUID(), name, site: station, organizationId: tank?.organizationId||db.activeOrganizationId||db.settings.find((setting:Row)=>setting.site===station)?.organizationId, product, capacity, opening };
      if (tank) next.tanks = next.tanks.map((t: Row) => t.id === tank.id ? record : t);
      else next.tanks.push(record);
      save(next, (tank ? 'Edited tank ' : 'Created tank ') + name + ' · ' + record.id);
      notify(tank ? 'Tank updated' : 'Tank created');
    }
    close();
    } catch (problem) {
      setError((problem as Error).message);
    }
  }

  return <Drawer title={title} variant={mode === 'delete' ? 'dialog' : 'drawer'} closeOnOutsideClick={mode === 'view'} onClose={close}>
    {mode === 'view' && tank ? <div className="drawer-body"><Details items={[
      ['Tank name', tank.name], ['Site', tank.site], ['Fuel', productName], ['Capacity', tank.capacity.toLocaleString() + ' L'], ['Opening stock', tank.opening.toLocaleString() + ' L'],
      ['Nozzles', db.nozzles.filter((n: Row) => n.tank === tank.id).map((n: Row) => n.name).join(', ') || 'None'],
    ]}/></div> : <form onSubmit={submit}><div className="drawer-body">
      {mode === 'delete' ? <p>{locked ? 'This tank has a nozzle or past records linked to it, so it cannot be deleted.' : 'Delete ' + tank?.name + ' from ' + tank?.site + '?'}</p> : <>
        <label className="field">Tank name<input name="name" required autoFocus defaultValue={tank?.name} maxLength={100}/></label>
        <label className="field">Site<select name="site" required defaultValue={tank?.site || (site === 'All Sites' ? sites[0] : site)}>{sites.map(s => <option key={s} disabled={locked && s !== tank?.site}>{s}</option>)}</select></label>
        <label className="field">Fuel product<select name="product" required defaultValue={tank?.product || ''}><option value="" disabled>Select fuel</option>{fuels.map((p: Row) => <option key={p.id} value={p.id} disabled={locked && p.id !== tank?.product}>{p.name}</option>)}</select></label>
        <label className="field">Capacity (L)<input name="capacity" type="number" required min="0.001" step="any" defaultValue={tank?.capacity}/></label>
        <label className="field">Opening stock (L)<input name="opening" type="number" required disabled={locked} min="0" step="any" defaultValue={tank?.opening ?? 0}/></label>
        {locked && <p className="helper">This tank already has records, so only its name and capacity can change.</p>}
      </>}
      <FormError>{error}</FormError>
    </div><div className="drawer-footer"><button className="button" type="button" onClick={close}>Cancel</button>
      <button className="button primary" disabled={mode === 'delete' && locked}>{mode === 'delete' ? 'Delete tank' : 'Save tank'}</button>
    </div></form>}
  </Drawer>;
}

export function Tanks(props: OpsProps & { toggle: (tank: Row) => void }) {
  const { db, site } = props;
  const [editor, setEditor] = useState<Editor | null>(null);
  const tanks = db.tanks.filter((tank: Row) => site === 'All Sites' || tank.site === site);
  return <>
    <PageHeading title="Tanks"><button className="button primary" onClick={() => setEditor({mode:'create'})}><Plus size={16}/>Add tank</button></PageHeading>
    <section className="panel"><div className="table-scroll"><table><thead><tr>{['Tank','Site','Fuel product','Capacity (L)','Opening stock (L)','Status','Actions'].map(title => <th key={title}>{title}</th>)}</tr></thead><tbody>
      {tanks.map((tank: Row) => <tr key={tank.id}><td><div className="station-cell"><span className="station-icon"><Droplets size={18}/></span><strong>{tank.name}</strong></div></td>
        <td>{tank.site}</td><td>{db.products.find((p: Row) => p.id === tank.product)?.name}</td><td>{tank.capacity.toLocaleString()}</td><td>{tank.opening.toLocaleString()}</td><td><Badge>{tank.status || 'Active'}</Badge></td>
        <td><div className="row-actions">{([['view',Eye],['edit',Pencil],['delete',Trash2]] as const).map(([mode,Icon]) => <button key={mode} title={{view:'View tank',edit:'Edit tank',delete:'Delete tank'}[mode]} aria-label={mode + ' ' + tank.name + ' at ' + tank.site} onClick={() => setEditor({mode,tank})}><Icon size={16}/></button>)}<button title={tank.status === 'Inactive' ? 'Enable tank' : 'Disable tank'} aria-label={(tank.status === 'Inactive' ? 'Enable ' : 'Disable ') + tank.name + ' at ' + tank.site} onClick={() => props.toggle(tank)}><Power size={16}/></button></div></td>
      </tr>)}
      {!tanks.length && <tr><td colSpan={7}>No tanks here yet. Add a tank first, then its nozzles.</td></tr>}
    </tbody></table></div></section>
    {editor && <TankDialog {...props} editor={editor} close={() => setEditor(null)}/>}
  </>;
}
