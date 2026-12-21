import { useState } from 'react';
import { Check, Clock } from 'lucide-react';
import { applyForm, closingChecklist, FormError as FormProblem } from '@/lib/api/forms';
import { hasHistory } from '@/lib/api/manager';
import { liters, money, number, type Row } from '@/lib/api/model';
import { tankLevels } from '@/lib/api/operations';
import { allowedTransactionTypes, isManager } from '@/lib/api/permissions';
import { formatDate, today } from '@/lib/utils';
import { Badge, FormError } from '@/components/ui/Display';
import { Drawer } from '@/components/ui/Drawer';

export type FormDialog = { kind: string; row?: Row; site?: string; expenseShift?: string };
type Option = string | { id: string; name: string };
type Props = {
  dialog: FormDialog;
  db: Row;
  full: Row;
  account: Row;
  organizationId?: string;
  sites: string[];
  /** Stores the change. Throws when it cannot be saved. */
  onSave: (next: Row, action: string) => void;
  onSaved: (kind: string, record: Row) => void;
  onClose: () => void;
};

const titles: Record<string, string> = {
  Price: 'Change price', Reading: 'Record meter reading', DIP: 'Record tank dip', NFR: 'Bill rent', 'Rent payment': 'Collect rent',
  Sale: 'Record lubricant sale', Transaction: 'Add transaction', Profile: 'Edit profile', Password: 'Change password', 'Reset password': 'Set new password',
  Vehicle: 'Add vehicle', 'Open shift': 'Open shift', 'Close shift': 'Close shift', Reopen: 'Reopen shift', Void: 'Void transaction',
};
const submitLabels: Record<string, string> = {
  Price: 'Change price', 'Open shift': 'Open shift', 'Close shift': 'Close shift', Reopen: 'Reopen shift', Void: 'Void transaction', Password: 'Change password', 'Reset password': 'Set password',
};
/** Choices that belong to a site, so they are cleared when the site changes. */
const siteChoices = ['account', 'destination', 'customer', 'vehicle', 'meter', 'tank', 'facility'];

function addDays(date: string, days: number) {
  const day = new Date(date + 'T12:00:00Z');
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

export function RecordDialog({ dialog, db, full, account, organizationId, sites, onSave, onSaved, onClose }: Props) {
  const { kind, expenseShift } = dialog;
  const row: Row = dialog.row || {};
  const manager = isManager(account);
  const [values, setValues] = useState<Row>(row);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const site: string = manager ? account.site : expenseShift ? dialog.site : values.site || dialog.site || sites[0];
  const product = (id: string): Row => db.products.find((p: Row) => p.id === id) || {};
  const atSite = (table: string): Row[] => db[table].filter((r: Row) => r.site === site && r.status !== 'Inactive');
  const shift = db.shifts.find((s: Row) => s.site === site && s.status === 'Open');
  const used = hasHistory(db, row.id);

  function change(key: string, value: string) {
    setValues((current) => {
      const next = { ...current, [key]: value };
      const cleared = key === 'site' ? siteChoices : key === 'type' && kind === 'Transaction' ? [...siteChoices, 'method', 'qty', 'rate', 'amount'] : key === 'customer' ? ['vehicle'] : key === 'organizationId' ? ['site'] : [];
      for (const name of cleared) delete next[name];
      return next;
    });
  }

  function field(label: string, key: string, type = 'text', initial: string | number = '', options: { optional?: boolean; whole?: boolean; hint?: string } = {}) {
    const numeric = type === 'number';
    return (
      <label className="field">
        {label}{options.optional && ' (optional)'}
        <input name={key} type={type} required={!options.optional} value={values[key] ?? initial} onChange={(e) => change(key, e.target.value)}
          min={numeric ? 0 : undefined} step={numeric ? (options.whole ? 1 : 'any') : undefined}
          minLength={type === 'password' && key !== 'current' ? 8 : undefined}
          autoComplete={type === 'password' ? (key === 'current' ? 'current-password' : 'new-password') : undefined} />
        {options.hint && <small className="helper">{options.hint}</small>}
      </label>
    );
  }
  function select(label: string, key: string, choices: Option[], initial = '', empty = `No ${label.toLowerCase()} to choose from yet.`) {
    const items = choices.map((choice) => (typeof choice === 'string' ? { id: choice, name: choice } : choice));
    const value = values[key] ?? initial;
    return (
      <label className="field">
        {label}
        <select name={key} required value={items.some((item) => item.id === value) ? value : ''} onChange={(e) => change(key, e.target.value)}>
          <option value="" disabled>Choose</option>
          {items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        {!items.length && <small className="helper">{empty}</small>}
      </label>
    );
  }
  const fixed = (label: string, value: string) => <label className="field">{label}<input readOnly value={value} /></label>;
  const siteField = () => manager || expenseShift || used ? fixed('Site', used ? row.site : site) : select('Site', 'site', sites, site);
  const accountField = (label = 'Account', key = 'account') => select(label, key, atSite('accounts').map((a) => ({ id: a.id, name: a.name })), row[key], 'This site has no active account. Add one under Accounts first.');
  const customerField = () => select('Customer', 'customer', atSite('customers').map((c) => ({ id: c.id, name: c.name })), row.customer, 'This site has no customers yet.');
  const notes = field('Notes', 'notes', 'text', '', { optional: true });
  const tankOptions = atSite('tanks').map((t) => ({ id: t.id, name: t.name + ' · ' + (product(t.product).name || 'No fuel') }));

  function transactionFields() {
    const type = expenseShift ? 'Expense' : values.type || 'Expense', method = values.method || 'Cash';
    const typeField = expenseShift
      ? <div className="form-summary">Expense for the {formatDate(shift?.date)} shift</div>
      : select('Type', 'type', allowedTransactionTypes(account), 'Expense');
    const reference = field('Reference or invoice number', 'reference');
    const payment = (methods = ['Cash', 'Bank']) => <>{select('Paid by', 'method', methods, 'Cash')}{method !== 'Credit' && accountField()}</>;

    if (type === 'Customer Credit Fuel Sale') {
      const readings = db.meters.filter((r: Row) => r.shift === shift?.id && r.status !== 'Void');
      const vehicles = db.customers.find((c: Row) => c.id === values.customer)?.vehicles || [];
      return <>{siteField()}{typeField}{customerField()}
        {select('Vehicle', 'vehicle', vehicles.map((v: Row) => ({ id: v.id, name: v.registration })), '', values.customer ? 'This customer has no vehicles yet. Add one on the customer page.' : 'Choose a customer first.')}
        {select('Meter reading', 'meter', readings.map((r: Row) => ({ id: r.id, name: (db.nozzles.find((n: Row) => n.id === r.nozzle)?.name || 'Nozzle') + ' · ' + product(r.product).name + ' · ' + number(liters(r)) + ' L' })), '', 'Record a meter reading in this shift first.')}
        {field('Litres', 'qty', 'number')}{reference}{notes}</>;
    }
    if (type === 'Fuel Stock Receipt') return <>{siteField()}{typeField}{field('Supplier', 'party')}{select('Tank', 'tank', tankOptions)}
      {field('Litres received', 'qty', 'number')}{field('Purchase price per litre (PKR)', 'rate', 'number')}
      <div className="form-summary">Total: {money(Number(values.qty || 0) * Number(values.rate || 0))}</div>{payment(['Cash', 'Bank', 'Credit'])}{reference}{notes}</>;
    return <>{siteField()}{typeField}
      {type === 'Customer Payment' ? customerField() : field(type === 'Supplier Payment' ? 'Supplier' : type === 'Expense' ? 'What was it for?' : 'Description', 'party')}
      {field('Amount (PKR)', 'amount', 'number')}{payment()}{type === 'Transfer' && accountField('Move to account', 'destination')}{reference}{notes}</>;
  }

  function userFields() {
    const role = row.role || values.role || 'Operation Manager';
    const organizations: Row[] = full.organizations.filter((o: Row) => o.status === 'Active');
    const chosen = row.organizationId || values.organizationId || organizationId;
    // Every organization's sites, not only the one that is open now.
    const siteNames = full.settings.filter((s: Row) => s.organizationId === chosen && s.status !== 'Inactive').map((s: Row) => s.site);
    return <>{field('Full name', 'name')}{field('Email', 'email', 'email')}{field('Phone', 'phone', 'tel')}
      {row.id ? fixed('Role', row.role) : select('Role', 'role', ['Portal Admin', 'Operation Manager'], 'Operation Manager')}
      {row.id ? fixed('Organization', full.organizations.find((o: Row) => o.id === row.organizationId)?.name || '—') : select('Organization', 'organizationId', organizations.map((o) => ({ id: o.id, name: o.name })), chosen)}
      {role === 'Operation Manager' && select('Site', 'site', siteNames, row.site)}
      {row.id && select('Status', 'status', ['Active', 'Inactive'], row.status)}
      {field(row.id ? 'New password' : 'Password', 'password', 'password', '', { optional: !!row.id, hint: row.id ? 'Leave this blank to keep the current password.' : 'At least 8 characters.' })}</>;
  }

  function priceFields() {
    const open: Row[] = db.nozzles.filter((n: Row) => n.product === row.id && n.status === 'Active' && db.shifts.some((s: Row) => s.site === n.site && s.status === 'Open'));
    return <><div className="form-summary"><strong>{row.name}</strong><p>Now {money(row.price)}. The new price starts as soon as you save.</p></div>
      {field('New price (PKR)', 'newprice', 'number')}{field('Reason', 'notes')}
      {!!open.length && <><h3>Meter readings right now</h3><p className="helper">Fuel sold before these readings stays at the old price.</p>
        {open.map((n) => {
          const current = db.shifts.find((s: Row) => s.site === n.site && s.status === 'Open');
          const last = db.meters.filter((r: Row) => r.nozzle === n.id && r.shift === current.id).at(-1);
          return <div key={n.id}>{field(n.site + ' · ' + n.name, 'snap_' + n.id, 'number', last?.closing ?? n.opening)}</div>;
        })}</>}</>;
  }

  function closeShiftFields() {
    const { nozzles, tanks } = closingChecklist(db, row);
    const items = [...nozzles.map((n) => ({ ...n, name: n.name + ' final reading' })), ...tanks.map((t) => ({ ...t, name: t.name + ' dip' }))];
    return <><div className="form-summary"><strong>{row.site}</strong><p>Shift for {formatDate(row.date)}</p></div>
      {items.map((item) => <div className="check-row" key={item.id}>{item.done ? <Check size={17} /> : <Clock size={17} />} {item.name} <Badge>{item.done ? 'Done' : 'Missing'}</Badge></div>)}
      {notes}<p className="helper">Once the shift is closed its readings, dips and transactions are locked.</p></>;
  }

  function fields() {
    switch (kind) {
      case 'User': return userFields();
      case 'Price': return priceFields();
      case 'Transaction': return transactionFields();
      case 'Close shift': return closeShiftFields();
      case 'Organization': return <>{field('Organization name', 'name')}{row.id ? select('Status', 'status', ['Active', 'Inactive'], row.status) : field('First site name', 'siteName')}</>;
      case 'Site': return <>{row.id ? fixed('Site name', row.name) : field('Site name', 'site')}{field('Address', 'address', 'text', '', { optional: true })}
        {field('Shift opening time', 'start', 'time', '07:00', { hint: 'A shift lasts 24 hours. A new time applies from the next shift.' })}
        {!row.id && <p className="helper">After saving, add its Operation Manager under User Management.</p>}</>;
      case 'Profile': return <>{field('Full name', 'name')}{field('Email', 'email', 'email')}{field('Phone', 'phone', 'tel', '', { optional: true })}</>;
      case 'Password': return <>{field('Current password', 'current', 'password')}{field('New password', 'password', 'password', '', { hint: 'At least 8 characters.' })}{field('New password again', 'confirm', 'password')}</>;
      case 'Reset password': return <><div className="form-summary"><strong>{row.name}</strong><p>{row.email}</p></div>{field('New password', 'password', 'password', '', { hint: 'At least 8 characters.' })}{field('New password again', 'confirm', 'password')}
        <p className="helper">The old password stops working. Tell {row.name} the new one yourself.</p></>;
      case 'Product': {
        const lubricant = (values.category || 'Fuel') === 'Lubricant';
        return <>{field('Product name', 'name')}{field('Product code', 'code')}{used ? fixed('Category', row.category) : select('Category', 'category', ['Fuel', 'Lubricant'], 'Fuel')}
          {row.id ? <div className="form-summary">Price: {money(row.price)}. Use Change price to update it.</div> : field('Selling price (PKR)', 'price', 'number')}
          {lubricant && <>{field('Brand', 'brand')}{field('Pack size', 'pack')}{field('Packs in stock', 'stock', 'number', 0, { whole: true })}</>}{notes}</>;
      }
      case 'Customer': return <>{field('Company or customer name', 'name')}{field('Contact person', 'contact')}{field('Phone', 'phone', 'tel')}{siteField()}
        {field('Credit limit (PKR)', 'limit', 'number', 500000)}{!row.id && field('Amount already owed (PKR)', 'opening', 'number', 0)}{field('Days to pay', 'terms', 'number', 30, { whole: true })}{notes}</>;
      case 'Vehicle': return <>{field('Registration number', 'registration')}{select('Vehicle type', 'type', ['Truck', 'Bus', 'Van', 'Car', 'Motorcycle'], 'Truck')}{field('Driver', 'driver', 'text', '', { optional: true })}{field('Driver phone', 'phone', 'tel', '', { optional: true })}</>;
      case 'Account': return <>{field('Account name', 'name')}{select('Type', 'type', ['Cash', 'Bank'], 'Cash')}
        {values.type === 'Bank' && <>{field('Bank', 'bank')}{field('Account number or IBAN', 'number')}</>}{siteField()}{!row.id && field('Opening balance (PKR)', 'opening', 'number', 0)}</>;
      case 'Facility': return <>{field('Facility name', 'name')}{select('Type', 'type', ['Shopping Mart', 'Service Center', 'ATM', 'Car Wash', 'Kiosk', 'Advertising Space', 'Other'], row.type)}{siteField()}
        {field('Tenant', 'tenant', 'text', '', { optional: true })}{field('Monthly rent (PKR)', 'rent', 'number', 0)}{field('Agreement starts', 'start', 'date', today())}
        {field('Agreement ends', 'end', 'date', addDays(today(), 365))}{field('Rent due day of the month', 'due', 'number', 5, { whole: true })}{notes}</>;
      case 'Nozzle': return <>{field('Nozzle name', 'name')}{siteField()}{select('Tank', 'tank', tankOptions, row.tank, 'This site has no tanks. Add a tank first.')}
        {used ? fixed('Opening meter', number(row.opening)) : field('Opening meter', 'opening', 'number', 0)}<p className="helper">The nozzle sells whatever fuel is in its tank.</p></>;
      case 'Reading': {
        const last: Row | undefined = db.meters.filter((r: Row) => r.nozzle === row.id && r.shift === shift?.id && r.status !== 'Void').at(-1);
        return <><div className="form-summary"><strong>{row.name} · {product(row.product).name}</strong><p>Opening meter: {number(last?.opening ?? row.opening)}</p><p>Rate: {money(last?.rate ?? product(row.product).price)} per litre</p></div>
          {field('Closing meter', 'closing', 'number', last?.closing ?? row.opening)}{field('Testing litres', 'testing', 'number', last?.testing ?? 0)}</>;
      }
      case 'DIP': return <><div className="form-summary"><strong>{row.name} · {row.site}</strong><p>Expected stock: {number(tankLevels(db, row).expected)} L</p></div>
        {field('Measured stock (L)', 'physical', 'number', shift?.dips?.[row.id] ?? '')}{field('Reason for a difference', 'notes', 'text', '', { optional: true })}</>;
      case 'Sale': {
        const chosen = product(values.product);
        const lubricants = db.products.filter((p: Row) => p.category === 'Lubricant' && p.status === 'Active');
        return <>{siteField()}{select('Product', 'product', lubricants.map((p: Row) => ({ id: p.id, name: `${p.name} · ${p.pack || 'pack'} · ${p.stock} in stock` })))}{field('Packs sold', 'qty', 'number', 1, { whole: true })}
          {chosen.id && <div className="form-summary">Total: {money(chosen.price * Number(values.qty ?? 1))}</div>}{select('Paid by', 'method', ['Cash', 'Bank', 'Credit'], 'Cash')}
          {values.method === 'Credit' ? customerField() : accountField()}{notes}</>;
      }
      case 'NFR': return <>{siteField()}{select('Facility', 'facility', atSite('facilities').map((f) => ({ id: f.id, name: f.name })), '', 'This site has no facilities yet.')}{field('Month', 'period', 'month', today().slice(0, 7))}
        {field('Due date', 'due', 'date', today())}{field('Amount billed (PKR)', 'amount', 'number')}{field('Amount received now (PKR)', 'received', 'number', 0)}{accountField()}{notes}</>;
      case 'Rent payment': return <><div className="form-summary">Still owed: {money(row.amount - row.received)}</div>{field('Amount (PKR)', 'amount', 'number')}{accountField()}</>;
      case 'Open shift': return <>{siteField()}{field('Shift date', 'businessDate', 'date', today())}<p className="helper">Opening meters and tank stock are carried over from the last closed shift.</p></>;
      case 'Reopen': return <>{field('Reason for reopening', 'notes')}<p className="helper">Only the latest shift at a site can be reopened.</p></>;
      case 'Void': return <><p>{row.type} of {money(row.amount)}, reference {row.reference}. Voiding takes it out of every balance and report.</p>{field('Reason for voiding', 'notes')}</>;
      default: return null;
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const entered = Object.fromEntries(new FormData(event.currentTarget));
      const { next, record, action } = await applyForm({ kind, db, full, account, organizationId, row, site, expenseShift, values: { ...values, ...entered } });
      onSave(next, action);
      onSaved(kind, record);
    } catch (problem) {
      if (!(problem instanceof FormProblem)) console.error(problem);
      setError((problem as Error).message || 'This could not be saved. Try again.');
      setSaving(false);
    }
  }

  const title = kind === 'Transaction' && expenseShift ? 'Add expense' : titles[kind] || (row.id ? 'Edit ' : 'Add ') + kind.toLowerCase();
  return (
    <Drawer title={title} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="drawer-body">{fields()}<FormError>{error}</FormError></div>
        <div className="drawer-footer">
          <button type="button" className="button" onClick={onClose}>Cancel</button>
          <button className="button primary" type="submit" disabled={saving}>{saving ? 'Saving…' : submitLabels[kind] || 'Save'}</button>
        </div>
      </form>
    </Drawer>
  );
}
