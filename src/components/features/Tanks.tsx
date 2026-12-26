import React, { useState } from 'react';
import { Droplets, Eye, Pencil, Plus, Power, Trash2 } from 'lucide-react';
import { hasHistory } from '@/lib/api/operations';
import { Badge, Details, FormError, PageHeading } from '@/components/ui/Display';
import { Drawer } from '@/components/ui/Drawer';
import { Select } from '@/components/ui/Select';
import type { OpsProps } from './ShiftSales';
import { Row } from '@/lib/api/model';
import { t } from '@/lib/i18n';

type Editor = { mode: 'create' | 'edit' | 'view' | 'delete'; tank?: Row };

function TankDialog({ db, site, sites, save, notify, editor, close }: OpsProps & {editor: Editor; close: () => void}) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [newId] = useState(() => crypto.randomUUID());
  const { tank, mode } = editor;
  const locked = !!tank && hasHistory(db, tank.id);
  const fuels = db.products.filter((p: Row) => p.category === 'Fuel' && (p.status === 'Active' || tank?.product === p.id));
  const title = {create: 'Add tank', edit: 'Edit tank', view: 'Tank details', delete: 'Delete tank'}[mode];
  const productName = db.products.find((p: Row) => p.id === tank?.product)?.name;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const entered = Object.fromEntries(new FormData(event.currentTarget));
    setSaving(true);
    setError('');
    try {
      if (mode === 'delete') await save('Delete tank', { row: tank!.id });
      else await save('Tank', { ...entered, row: tank?.id, newId });
      notify(mode === 'delete' ? t('Tank deleted') : tank ? t('Tank updated') : t('Tank created'));
      close();
    } catch (problem) {
      setError((problem as Error).message);
      setSaving(false);
    }
  }

  return <Drawer title={title} variant={mode === 'delete' ? 'dialog' : 'drawer'} closeOnOutsideClick={mode === 'view'} onClose={close}>
    {mode === 'view' && tank ? <div className="drawer-body"><Details items={[
      ['Tank name', tank.name], ['Site', tank.site], ['Fuel', productName], ['Capacity', t('{0} L', tank.capacity.toLocaleString('en-PK'))], ['Opening stock', t('{0} L', tank.opening.toLocaleString('en-PK'))],
      ['Nozzles', db.nozzles.filter((n: Row) => n.tank === tank.id).map((n: Row) => n.name).join(', ') || t('None')],
    ]}/></div> : <form onSubmit={submit}><div className="drawer-body">
      {mode === 'delete' ? <p>{locked ? t('This tank has a nozzle or past records linked to it, so it cannot be deleted.') : t('Delete {0} from {1}?', tank?.name, tank?.site)}</p> : <>
        <label className="field">{t('Tank name')}<input name="name" required autoFocus defaultValue={tank?.name} maxLength={100}/></label>
        <label className="field">{t('Site')}<Select name="site" required defaultValue={tank?.site || (site === 'All Sites' ? sites[0] : site)} options={sites.map(s => ({ id: s, name: s, disabled: !!tank && s !== tank.site }))}/></label>
        <label className="field">{t('Fuel product')}<Select name="product" required defaultValue={tank?.product} placeholder="Choose a fuel" options={fuels.map((p: Row) => ({ id: p.id, name: p.name, disabled: locked && p.id !== tank?.product }))}/></label>
        <label className="field">{t('Capacity (L)')}<input name="capacity" type="number" required min="0.001" step="any" defaultValue={tank?.capacity}/></label>
        <label className="field">{t('Opening stock (L)')}<input name="opening" type="number" required disabled={locked} min="0" step="any" defaultValue={tank?.opening ?? 0}/></label>
        {locked && <p className="helper">{t('This tank already has records, so only its name and capacity can change.')}</p>}
      </>}
      <FormError>{error}</FormError>
    </div><div className="drawer-footer"><button className="button" type="button" onClick={close}>{t('Cancel')}</button>
      <button className="button primary" disabled={saving || (mode === 'delete' && locked)}>{saving ? t('Saving…') : mode === 'delete' ? t('Delete tank') : t('Save tank')}</button>
    </div></form>}
  </Drawer>;
}

export function Tanks(props: OpsProps & { toggle: (tank: Row) => void }) {
  const { db, site } = props;
  const [editor, setEditor] = useState<Editor | null>(null);
  const tanks = db.tanks.filter((tank: Row) => site === 'All Sites' || tank.site === site);
  return <>
    <PageHeading title="Tanks"><button className="button primary" onClick={() => setEditor({mode:'create'})}><Plus size={16}/>{t('Add tank')}</button></PageHeading>
    <section className="panel"><div className="table-scroll"><table><thead><tr>{['Tank','Site','Fuel product','Capacity (L)','Opening stock (L)','Status','Actions'].map(title => <th key={title}>{t(title)}</th>)}</tr></thead><tbody>
      {tanks.map((tank: Row) => <tr key={tank.id}><td><div className="station-cell"><span className="station-icon"><Droplets size={18}/></span><strong>{tank.name}</strong></div></td>
        <td>{tank.site}</td><td>{db.products.find((p: Row) => p.id === tank.product)?.name}</td><td>{tank.capacity.toLocaleString('en-PK')}</td><td>{tank.opening.toLocaleString('en-PK')}</td><td><Badge>{tank.status || 'Active'}</Badge></td>
        <td><div className="row-actions">{([['view',Eye],['edit',Pencil],['delete',Trash2]] as const).map(([mode,Icon]) => <button key={mode} title={t({view:'View tank',edit:'Edit tank',delete:'Delete tank'}[mode])} aria-label={t(mode + ' {0} at {1}', tank.name, tank.site)} onClick={() => setEditor({mode,tank})}><Icon size={16}/></button>)}<button title={tank.status === 'Inactive' ? t('Enable tank') : t('Disable tank')} aria-label={t(tank.status === 'Inactive' ? 'Enable {0} at {1}' : 'Disable {0} at {1}', tank.name, tank.site)} onClick={() => props.toggle(tank)}><Power size={16}/></button></div></td>
      </tr>)}
      {!tanks.length && <tr><td colSpan={7}><div className="empty"><Droplets size={24}/><p>{t('No tanks here yet. Add a tank first, then its nozzles.')}</p></div></td></tr>}
    </tbody></table></div></section>
    {editor && <TankDialog {...props} editor={editor} close={() => setEditor(null)}/>}
  </>;
}
