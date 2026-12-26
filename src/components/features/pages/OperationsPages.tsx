import { useState } from 'react';
import { Activity, ArrowLeft, ArrowRight, Building2, Check, CheckCheck, Droplets, Eye, Fuel, History, ListChecks, Package, Pencil, Plus, Receipt, Trash2, Users, Wallet } from 'lucide-react';
import { liters, money, number, outstanding, revenue, type Row } from '@/lib/api/model';
import { closedLate, fuelSales, salesByPayment, shiftOrder, tankLevels } from '@/lib/api/operations';
import { canUse, isManager, isSuperAdmin } from '@/lib/api/permissions';
import { formatDate, formatMoment } from '@/lib/utils';
import { Badge, DataTable, Details, PageHeading, Stats } from '@/components/ui/Display';
import { PageView } from '@/components/ui/PageContent';
import { Swap } from '@/components/ui/Swap';
import { Tabs } from '@/components/ui/Tabs';
import { PaymentLines } from '../PaymentLines';
import { ReadingsSheet } from '../ReadingsSheet';
import { DeleteRequests, DeleteShiftButton } from '../ShiftDeletion';
import { AddButton, ExportButton, FilterBar, GainLoss, listed, nameOf, RowActions, status, total, TwoLines, type PageProps } from './shared';

export function ShiftButton({ page }: { page: PageProps }) {
  const { shift, open, shiftSite } = page;
  if (!shiftSite) return null;
  return <button className="button primary" onClick={() => open(shift ? 'Close shift' : 'Open shift', shift)}>{shift ? 'Close shift' : 'Open shift'}<ArrowRight size={15} /></button>;
}

export function MeterReadingsPage({ page }: { page: PageProps }) {
  const { db, shift, shiftSite, open, site } = page;
  const names = ['Meter readings', 'Nozzles'];
  const [tab, setTab] = useState(names[0]);
  const [sheet, setSheet] = useState<Row | null>(null);
  const nozzles: Row[] = db.nozzles.filter((n: Row) => n.site === shiftSite);
  const active = nozzles.filter((n) => n.status === 'Active').map((n) => {
    const readings: Row[] = db.meters.filter((m: Row) => m.nozzle === n.id && m.shift === shift?.id && m.status !== 'Void');
    return { n, readings, last: readings.at(-1), testing: total(readings, (r) => Number(r.testing)), net: total(readings, liters), revenue: total(readings, revenue) };
  });

  const taken = active.flatMap((a) => a.readings);
  const products = fuelSales(db, shiftSite, taken);

  return <>
    <PageHeading title="Nozzle & Meter Readings">
      <ExportButton onClick={() => page.exportRows('meter-readings', db.meters.filter((m: Row) => m.site === shiftSite))} />
      <AddButton page={page} kind="Nozzle" label="Add nozzle" />
    </PageHeading>
    <div className="shift-banner">
      <div><strong>{shiftSite || 'No site yet'}</strong><span className="muted">{shift ? 'Shift for ' + formatDate(shift.date) : 'No open shift'}</span></div>
      <div className="heading-actions">
        {shift && active.length > 1 && canUse(page.account, 'Reading') && <button className="button" onClick={() => setSheet(shift)}><ListChecks size={16} />Enter all readings</button>}
        <ShiftButton page={page} />
      </div>
    </div>
    {sheet && <ReadingsSheet db={db} shift={sheet} save={page.save} onSaved={(text) => { setSheet(null); page.notify(text, 7000); }} onClose={() => setSheet(null)} />}
    {site === 'All Sites' && page.sites.length > 1 && <p className="helper">Showing {shiftSite}. Pick another site at the top of the page to see its nozzles.</p>}
    <Tabs names={names} value={tab} onChange={setTab} />
    <section className="panel"><Swap view={tab} order={names}>
      {tab === 'Nozzles'
        ? <DataTable headers={['Nozzle', 'Fuel', 'Tank', 'Opening meter', 'Status', 'Actions']} empty="No nozzles at this site yet."
          rows={nozzles.map((n) => ({ key: n.id, cells: [n.name, nameOf(db.products, n.product), nameOf(db.tanks, n.tank), number(n.opening), status(n), <RowActions key="a" page={page} row={n} kind="Nozzle" table="nozzles" />] }))} />
        : <DataTable headers={['Nozzle', 'Opening', 'Now', 'Testing (L)', 'Net litres', 'Revenue', 'Action']} empty="No active nozzles at this site yet."
          rows={active.map(({ n, readings, last, testing, net, revenue: earned }) => ({ key: n.id, cells: [
            <TwoLines key="n" main={n.name} small={nameOf(db.products, n.product)} />, number(readings[0]?.opening ?? n.opening), number(last?.closing ?? n.opening), number(testing), number(net), money(earned),
            <button key="b" className="button small-button" disabled={!shift} onClick={() => open('Reading', n)}>{last?.final ? <Check size={14} /> : <Pencil size={14} />}{last?.final ? 'Edit reading' : 'Record reading'}</button>,
          ] }))} />}
    </Swap></section>
    <Swap view={tab} order={names}>{tab === 'Meter readings' && !!taken.length && <section className="panel section-gap" aria-label="Current sale by product">
      <div className="panel-head"><h2>Current sale by product</h2></div>
      <DataTable headers={['Product', 'Net litres', 'Current sale']}
        rows={products.map((p) => ({ key: p.id, cells: [<strong key="n">{p.name}</strong>, number(p.litres), money(p.amount)] }))}
        footer={['FM', number(total(products, (p) => p.litres)), money(total(products, (p) => p.amount))]} />
    </section>}</Swap>
    <p className="helper">Net litres leave out testing. After a price change, fuel already sold keeps its old price.</p>
  </>;
}

export function StockPage({ page }: { page: PageProps }) {
  const { db, site } = page;
  const tanks: Row[] = db.tanks.filter((t: Row) => (site === 'All Sites' || t.site === site) && t.status !== 'Inactive');
  const rows = tanks.map((t) => ({ t, ...tankLevels(db, t) }));
  return <>
    <PageHeading title="Stock Reconciliation" note="Expected stock against the measured dip, for the open or latest shift.">
      <ExportButton onClick={() => page.exportRows('stock', rows.map(({ t, receipts, sold, expected, physical, dipMm, variance }) => ({ Tank: t.name, Site: t.site, Opening: t.opening, Received: receipts, Sold: sold, Expected: expected, 'Dip (MM)': dipMm ?? '', Measured: physical ?? '', Difference: variance ?? '' })))} />
    </PageHeading>
    {!tanks.length && <section className="panel"><p className="empty">No tanks here yet.</p></section>}
    <div className="tank-grid">{rows.map(({ t, shift, receipts, sold, expected, physical, dipMm, variance }) => {
      const percent = Math.max(0, (expected / t.capacity) * 100);
      return <section className="panel tank-card" key={t.id}>
        <div className="panel-head"><div><h2>{t.name}</h2><p>{nameOf(db.products, t.product)} · {t.site}</p></div><Droplets size={22} /></div>
        <div className="tank-level"><div style={{ height: Math.min(100, percent) + '%' }}>{percent > 0 && <i className="tank-wave" />}</div><strong>{percent.toFixed(1)}%<small>of {number(t.capacity)} L</small></strong></div>
        <Details items={[['Opening stock', number(t.opening) + ' L'], ['Received', number(receipts) + ' L'], ['Sold and testing', number(sold) + ' L'], ['Expected', number(expected) + ' L'],
          ['Dip (MM)', dipMm == null ? '—' : number(dipMm)], ['Measured dip', physical == null ? 'Not recorded' : number(physical) + ' L'], ['Gain or loss', variance == null ? '—' : <GainLoss key="g" litres={variance} />]]} />
        <button className="button full" disabled={shift?.status !== 'Open'} onClick={() => page.open('DIP', t)}><Plus size={16} />{shift?.status === 'Open' ? 'Record dip' : 'Open a shift to record a dip'}</button>
      </section>;
    })}</div>
  </>;
}

export function TransactionsPage({ page, range }: { page: PageProps; range: { from: string; to: string } }) {
  const { db } = page;
  const rows = listed(page, db.transactions, range);
  const live = rows.filter((t) => t.status !== 'Void');
  const sumOf = (type: string) => money(total(live.filter((t) => t.type === type), (t) => t.amount));
  const customers: Row[] = db.customers.filter((c: Row) => page.site === 'All Sites' || c.site === page.site);
  return <>
    <PageHeading title="Transactions">
      <ExportButton onClick={() => page.exportRows('transactions', rows)} />
      <AddButton page={page} kind="Transaction" label="Add transaction" />
    </PageHeading>
    <Stats items={[
      { label: 'Expenses', value: sumOf('Expense'), icon: Receipt },
      { label: 'Customer payments', value: sumOf('Customer Payment'), icon: Wallet },
      { label: 'Fuel purchases', value: sumOf('Fuel Stock Receipt'), icon: Fuel },
      { label: 'Customers owe', value: money(total(customers, (c) => outstanding(db, c))), icon: Users, note: 'Right now' },
    ]} />
    <section className="panel">
      <FilterBar {...page} statuses={['Posted', 'Void']} dates />
      <DataTable headers={['Transaction', 'Site', 'Party', 'Amount', 'Date', 'Status', 'Actions']} empty="No transactions match these filters."
        rows={rows.map((t) => ({ key: t.id, cells: [<TwoLines key="t" main={t.type} small={t.reference} />, t.site, t.party || '—', money(t.amount), formatDate(t.date), status(t),
          <div key="a" className="row-actions">
            <button title="View" aria-label={'View ' + t.reference} onClick={() => page.view(t)}><Eye size={16} /></button>
            {t.status !== 'Void' && canUse(page.account, 'Void') && <button title="Void" aria-label={'Void ' + t.reference} onClick={() => page.open('Void', t)}><Trash2 size={16} /></button>}
          </div>] }))} />
    </section>
  </>;
}

export function ShiftHistoryPage({ page, range }: { page: PageProps; range: { from: string; to: string } }) {
  const { db } = page;
  const [openId, setOpenId] = useState('');
  // Only the Super Admin is sent deleted shifts.
  const seesDeleted = isSuperAdmin(page.account), all: Row[] = [...db.shifts, ...db.deleted.shifts].sort(shiftOrder);
  const report = all.find((s) => s.id === openId);
  if (report) return <PageView view={report.id}><ShiftReport page={page} shift={report} back={() => setOpenId('')} /></PageView>;

  const rows = listed(page, all, range);
  const count = (name: string) => rows.filter((s) => s.status === name).length;
  return <PageView view="list">
    <PageHeading title="Shift History"><ExportButton onClick={() => page.exportRows('shifts', rows)} /></PageHeading>
    <Stats items={[{ label: 'Shifts', value: rows.length - count('Deleted'), icon: History }, { label: 'Open', value: count('Open'), icon: Activity }, { label: 'Closed', value: count('Closed'), icon: CheckCheck }, ...(seesDeleted ? [{ label: 'Deleted', value: count('Deleted'), icon: Trash2, note: 'Not in any total' }] : [])]} />
    <DeleteRequests page={page} />
    <section className="panel">
      <FilterBar {...page} statuses={['Open', 'Closed', ...(seesDeleted ? ['Deleted'] : [])]} dates />
      <DataTable headers={['Date', 'Site', 'Manager', 'Closed on', 'Status', 'Actions']} empty="No shifts match these filters."
        rows={rows.map((s) => ({ key: s.id, cells: [formatDate(s.date), s.site, s.manager, s.end ? <TwoLines key="e" main={formatMoment(s.end)} small={closedLate(db, s) && 'Closed late'} /> : s.status === 'Open' && closedLate(db, s) ? 'Late, still open' : '—', status(s), <div key="b" className="row-actions"><button className="text-button" onClick={() => setOpenId(s.id)}>View report<ArrowRight size={14} /></button><DeleteShiftButton page={page} shift={s} small /></div>] }))} />
    </section>
  </PageView>;
}

/** When an entry was really typed in, whatever day its shift is for, and when it was last changed. */
const entered = (r: Row) => <TwoLines key="at" main={formatMoment(r.createdAt)} small={r.updatedAt && Date.parse(r.updatedAt) - Date.parse(r.createdAt) > 6e4 && 'Changed ' + formatMoment(r.updatedAt)} />;

function ShiftReport({ page, shift, back }: { page: PageProps; shift: Row; back: () => void }) {
  const deleted = shift.status === 'Deleted';
  const db: Row = deleted ? { ...page.db, ...page.db.deleted } : page.db;
  const inShift = (table: string): Row[] => db[table].filter((r: Row) => r.shift === shift.id && r.status !== 'Void');
  const meters = inShift('meters'), payment = salesByPayment(db, new Set([shift.id])), expenses = total(inShift('transactions').filter((r) => r.type === 'Expense'), (r) => r.amount);
  return <>
    <button className="text-button" onClick={back}><ArrowLeft size={16} />Back to shift history</button>
    <PageHeading title={'Shift report, ' + formatDate(shift.date)} note={shift.site}>
      <button className="button" onClick={() => window.print()}>Print or save as PDF</button>
      {shift.status === 'Closed' && canUse(page.account, 'Reopen') && <button className="button" onClick={() => page.open('Reopen', shift)}>Reopen shift</button>}
      {!deleted && <DeleteShiftButton page={page} shift={shift} />}
    </PageHeading>
    <div className="shift-banner"><div><Badge>{shift.status}</Badge><strong>Managed by {shift.manager}</strong></div><span className="muted">Opened {formatMoment(shift.start)}{shift.end && ` · Closed ${formatMoment(shift.end)}`}{shift.status !== 'Deleted' && closedLate(db, shift) && ' · Late'}</span></div>
    {deleted && <div className="info-box"><Trash2 size={20} /><p>Deleted by {shift.deletedBy || 'an admin'} on {formatMoment(shift.deletedAt)}. {shift.deleteReason ? 'Reason: ' + shift.deleteReason : 'No reason given.'} These figures are not in any balance, stock or report.</p></div>}
    <Stats items={[
      { label: 'Fuel sales', value: money(total(meters, revenue)), icon: Fuel },
      { label: 'Expenses', value: money(expenses), icon: Receipt },
      { label: 'Net cash after expenses', value: money(payment.cash.amount - expenses), icon: Wallet, note: 'Fuel cash less expenses' },
      { label: 'Net litres', value: number(total(meters, liters)), icon: Droplets },
    ]} />
    <Stats items={[
      { label: 'Lubricant sales', value: money(total(inShift('sales'), (r) => r.qty * r.rate)), icon: Package },
      { label: 'Rent billed', value: money(total(inShift('nfr'), (r) => r.amount)), icon: Building2 },
    ]} />
    <section className="panel"><div className="panel-head"><h2>Fuel sales by rate</h2></div>
      <DataTable headers={['Nozzle', 'Fuel', 'Opening', 'Closing', 'Testing', 'Net litres', 'Rate', 'Revenue', 'Entered on']} empty="No readings in this shift."
        rows={meters.map((m) => ({ key: m.id, cells: [nameOf(db.nozzles, m.nozzle), nameOf(db.products, m.product), number(m.opening), number(m.closing), number(m.testing), number(liters(m)), money(m.rate), money(revenue(m)), entered(m)] }))} />
    </section>
    {payment.metered.litres > 0 && <section className="panel section-gap" aria-label="How fuel was paid for"><div className="panel-head"><h2>How fuel was paid for</h2></div>
      <div className="payment-lines"><PaymentLines sales={payment} expenses={expenses} /></div>
    </section>}
    <section className="panel section-gap"><div className="panel-head"><h2>Transactions</h2></div>
      <DataTable headers={['Type', 'Party', 'Reference', 'Amount', 'Entered on']} empty="No transactions in this shift." rows={inShift('transactions').map((t) => ({ key: t.id, cells: [t.type, t.party || '—', t.reference, money(t.amount), entered(t)] }))} />
    </section>
    {shift.notes && <div className="info-box"><p>Closing notes: {shift.notes}</p></div>}
    {isManager(page.account) && shift.status === 'Closed' && <p className="helper">Something wrong in this shift? Ask your admin to reopen it, or ask to delete it if it is the latest shift.</p>}
  </>;
}
