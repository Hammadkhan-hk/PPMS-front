import { useEffect, useState } from 'react';
import { CalendarClock, Droplets, Receipt, Trash2, Wallet } from 'lucide-react';
import { describeChange, loadHistory } from '@/lib/api/backend';
import { balance, money, number, type Row } from '@/lib/api/model';
import { closedLate, priceText, shiftDue, tankLevels } from '@/lib/api/operations';
import { isManager, isSuperAdmin, roleName } from '@/lib/api/permissions';
import { formatDate, formatMoment, plural } from '@/lib/utils';
import { DataTable, Details } from '@/components/ui/Display';
import { Drawer } from '@/components/ui/Drawer';
import { ltr, signed, t } from '@/lib/i18n';

const hidden = new Set(['id', 'organizationId', 'final', 'manager', 'stockBySite', 'notes', 'delivery', 'billed']);
const labels: Record<string, string> = {
  qty: 'Quantity', party: 'Party', businessDate: 'Business date', limit: 'Credit limit', terms: 'Days to pay', due: 'Due', rent: 'Monthly rent',
  voidReason: 'Void reason', receivedOn: 'Received on', destination: 'Moved to', opening: 'Opening', number: 'Account number', start: 'Starts', end: 'Ends', createdAt: 'Entered on', updatedAt: 'Last changed on',
};
/** Fields that hold another record's id, and where to find its name. */
const links: Record<string, string> = { product: 'products', tank: 'tanks', nozzle: 'nozzles', account: 'accounts', destination: 'accounts', customer: 'customers', facility: 'facilities' };
const moneyFields = new Set(['amount', 'price', 'rate', 'limit', 'rent', 'received']);

/** Fields that hold one of the app's own words, such as 'Cash' or 'Active'. */
const wordFields = new Set(['type', 'status', 'method', 'category', 'fuelType', 'kind']);

function readable(db: Row, key: string, value: unknown, row: Row) {
  if (links[key]) return db[links[key]].find((r: Row) => r.id === value)?.name || '—';
  if (key === 'shift') return formatDate(db.shifts.find((s: Row) => s.id === value)?.date);
  if (key === 'meter') return db.nozzles.find((n: Row) => n.id === db.meters.find((m: Row) => m.id === value)?.nozzle)?.name || '—';
  if (key === 'vehicle') return db.customers.find((c: Row) => c.id === row.customer)?.vehicles.find((v: Row) => v.id === value)?.registration || '—';
  if (key === 'createdAt' || key === 'updatedAt') return formatMoment(String(value));
  if (key === 'role') return t(roleName(String(value)));
  if (key === 'phone') return ltr(String(value));
  if (wordFields.has(key)) return t(String(value));
  if (moneyFields.has(key)) return money(Number(value));
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return formatDate(String(value));
  return typeof value === 'number' ? signed(value.toLocaleString('en-PK', { maximumFractionDigits: 7 })) : String(value);
}

export function DetailsDialog({ db, account, row, onClose }: { db: Row; account: Row; row: Row; onClose: () => void }) {
  const items = Object.entries(row)
    .filter(([key, value]) => !hidden.has(key) && value !== null && value !== undefined && value !== '' && typeof value !== 'object')
    .map(([key, value]): [string, React.ReactNode] => {
      const label = labels[key] || key.replace(/([A-Z])/g, ' $1').toLowerCase();
      return [label[0].toUpperCase() + label.slice(1), key === 'price' && row.priceBySite ? priceText(row) : readable(db, key, value, row)];
    });
  if (row.notes) items.push(['Notes', row.notes]);
  const [history, setHistory] = useState<Row[]>([]);
  const showHistory = !isManager(account);
  useEffect(() => {
    let open = true;
    if (showHistory) loadHistory(row.id).then((entries) => open && setHistory(entries), console.error);
    return () => { open = false; };
  }, [row.id, showHistory]);
  return (
    <Drawer title={row.name || row.reference || row.type || t('Details')} closeOnOutsideClick onClose={onClose}>
      <div className="drawer-body">
        <Details items={items} />
        {!!history.length && <><h3>{t('Changes')}</h3>{history.map((entry) => <p className="helper" key={entry.id}>{entry.at} · {entry.by}: {describeChange(entry.change)}</p>)}</>}
      </div>
    </Drawer>
  );
}

export function LedgerDialog({ db, row, onClose }: { db: Row; row: Row; onClose: () => void }) {
  const live = (rows: Row[]) => rows.filter((r) => r.status !== 'Void');
  const entry = (r: Row, type: string, amount: number) => ({ key: r.id + type, date: r.date || '', type, amount });
  const entries = [
    ...live(db.transactions).filter((tx) => tx.account === row.id && tx.type !== 'Expense').map((tx) => entry(tx, tx.type, ['Customer Payment', 'Fuel Collection', 'Adjustment'].includes(tx.type) ? tx.amount : -tx.amount)),
    ...live(db.transactions).filter((tx) => tx.type === 'Transfer' && tx.destination === row.id).map((tx) => entry(tx, 'Transfer in', tx.amount)),
    ...live(db.sales).filter((r) => r.account === row.id).map((r) => entry(r, 'Lubricant sale', r.qty * r.rate)),
    ...live(db.rentPayments).filter((r) => r.account === row.id).map((r) => entry(r, 'Rent', r.amount)),
  ].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <Drawer title={row.name} closeOnOutsideClick onClose={onClose}>
      <div className="drawer-body">
        <Details items={[['Balance now', <strong key="now">{money(balance(db, row))}</strong>], ['Opening balance', money(row.opening)]]} />
        <DataTable headers={['Date', 'Type', 'Amount']} rows={entries.map((e) => ({ key: e.key, cells: [formatDate(e.date), t(e.type), money(e.amount)] }))} empty="Nothing has gone in or out of this account yet." />
      </div>
    </Drawer>
  );
}

/** Sites with no account to put payments in, unpaid rent, tanks that need fuel, for managers and Admins shifts that should have closed and, for an Admin, requests to delete a shift, at the sites on screen. */
export function siteAlerts(db: Row, site: string, account: Row) {
  const here = (r: Row) => site === 'All Sites' || r.site === site;
  return {
    noAccount: db.settings.filter((s: Row) => here(s) && s.status !== 'Inactive' && !db.accounts.some((a: Row) => a.site === s.site && a.status !== 'Inactive')) as Row[],
    lateShifts: (isSuperAdmin(account) ? [] : db.shifts.filter((s: Row) => here(s) && s.status === 'Open' && closedLate(db, s))) as Row[],
    deleteRequests: (account.role === 'Portal Admin' ? db.deleteRequests.filter((r: Row) => here(r) && r.status === 'Waiting') : []) as Row[],
    unpaidRent: db.nfr.filter((r: Row) => here(r) && r.status !== 'Void' && r.received < r.amount) as Row[],
    lowTanks: db.tanks.filter((t: Row) => here(t) && t.status !== 'Inactive' && tankLevels(db, t).expected < t.capacity * 0.3) as Row[],
  };
}

export function AlertsDialog({ db, site, account, go, onClose }: { db: Row; site: string; account: Row; go: (page: string) => void; onClose: () => void }) {
  const { noAccount, unpaidRent, lowTanks, lateShifts, deleteRequests } = siteAlerts(db, site, account);
  return (
    <Drawer title="Alerts" closeOnOutsideClick onClose={onClose}>
      <div className="drawer-body">
        {!noAccount.length && !unpaidRent.length && !lowTanks.length && !lateShifts.length && !deleteRequests.length && <p>{t('Nothing needs your attention.')}</p>}
        {noAccount.map((s) => <div className="info-box" key={s.site}><Wallet size={20} /><p>{isManager(account)
          ? t('{0} has no cash or bank account, so customer payments cannot be saved. Ask your admin to add one.', s.site)
          : <>{t('{0} has no cash or bank account, so its manager cannot save customer payments. Add one.', s.site)}{' '}<button className="text-button" onClick={() => go('Accounts')}>{t('Open Accounts')}</button></>}</p></div>)}
        {lateShifts.map((s) => <div className="info-box" key={s.id}><CalendarClock size={20} /><p>{t('The shift for {0} at {1} is still open. It should have closed on {2}.', formatDate(s.date), s.site, formatMoment(shiftDue(db, s)))}{' '}<button className="text-button" onClick={() => go('Nozzle & Meter Readings')}>{t('Open meter readings')}</button></p></div>)}
        {deleteRequests.map((r) => <div className="info-box" key={r.id}><Trash2 size={20} /><p>{t('{0} asks to delete the shift for {1} at {2}.{3}', r.by || t('The manager'), formatDate(r.date), r.site, r.reason && ' ' + t('Reason: {0}', r.reason))}{' '}<button className="text-button" onClick={() => go('Shift History')}>{t('Open Shift History')}</button></p></div>)}
        {lowTanks.map((tank) => <div className="info-box" key={tank.id}><Droplets size={20} /><p>{t('{0} at {1} is down to {2} L, below 30% of its capacity.', tank.name, tank.site, number(tankLevels(db, tank).expected))}</p></div>)}
        {!!unpaidRent.length && <div className="info-box"><Receipt size={20} /><p>{t('{0} not fully paid: {1} still owed.', plural(unpaidRent.length, 'rent bill'), money(unpaidRent.reduce((n, r) => n + r.amount - r.received, 0)))}</p></div>}
      </div>
    </Drawer>
  );
}
