import { useState } from 'react';
import { Check, Clock } from 'lucide-react';
import { liters, money, number, type Row } from '@/lib/api/model';
import { expenseGroups, expenseHints, needsDescription, pastDescriptions } from '@/lib/api/cash';
import { closingChecklist, creditChoices, fuelSales, hasHistory, nextShiftDate, priceAt, priceText, shiftContents, siteStock, tankLevels, unbilledDeliveries } from '@/lib/api/operations';
import { firstPlanDay } from '@/lib/api/orderPlan';
import { allowedTransactionTypes, isManager, isSuperAdmin, roleName } from '@/lib/api/permissions';
import { addDays, formatDate, today } from '@/lib/utils';
import { Badge, Details, FormError } from '@/components/ui/Display';
import { Drawer } from '@/components/ui/Drawer';
import { Select, type SelectOption } from '@/components/ui/Select';
import { PastDayNote } from './PastDayNote';
import { GainLoss } from './pages/shared';
import { choices, ltr, t } from '@/lib/i18n';

export type FormDialog = { kind: string; row?: Row; site?: string; expenseShift?: string };
type Option = string | SelectOption;
type Props = {
  dialog: FormDialog;
  db: Row;
  full: Row;
  account: Row;
  organizationId?: string;
  sites: string[];
  /** Saves the form and returns the record's id. Throws when it cannot be saved. */
  onSave: (kind: string, entry: Row) => Promise<string>;
  onPassword: (current: string, password: string) => Promise<void>;
  /** `day` is the shift's day when that is not today. */
  onSaved: (kind: string, id: string, isNew: boolean, day?: string) => void;
  /** Sends the welcome email again. */
  onWelcome: (id: string) => void;
  onClose: () => void;
};

const titles: Record<string, string> = {
  Price: 'Change price', Reading: 'Record meter reading', DIP: 'Record tank dip', NFR: 'Bill rent', 'Rent payment': 'Collect rent',
  Sale: 'Record lubricant sale', Transaction: 'Add transaction', 'Credit purchase': 'Add credit purchase', Profile: 'Edit profile', Password: 'Change password', 'Reset password': 'Set new password',
  Vehicle: 'Add vehicle', 'Open shift': 'Open shift', 'Close shift': 'Close shift', Reopen: 'Reopen shift', Void: 'Void transaction',
  'Delete shift': 'Delete this shift?', 'Ask to delete shift': 'Ask to delete this shift', 'Decline deletion': 'Decline the request', 'Fuel order': 'Plan an order',
};
const submitLabels: Record<string, string> = {
  Price: 'Change price', 'Open shift': 'Open shift', 'Close shift': 'Close shift', Reopen: 'Reopen shift', Void: 'Void transaction', Password: 'Change password', 'Reset password': 'Set password',
  'Delete shift': 'Delete shift', 'Ask to delete shift': 'Send request', 'Decline deletion': 'Decline',
};
/** Choices that belong to a site, so they are cleared when the site changes. */
const siteChoices = ['account', 'destination', 'customer', 'vehicle', 'meter', 'tank', 'facility', 'delivery', 'stock'];
/** Forms that act on a record but start empty, instead of showing what the record holds. */
const startEmpty = ['Price', 'Void', 'Reopen', 'Rent payment', 'Reset password', 'Reading', 'DIP', 'Delete shift', 'Ask to delete shift', 'Decline deletion'];
/** Forms about the signed-in person or a new shift, which have no record to point at. */
const withoutRow = ['Profile', 'Password', 'Open shift'];

/** Forms whose entry goes into the open shift, so it counts for that shift's day. */
const intoShift = ['Reading', 'DIP', 'Sale', 'Transaction', 'Credit purchase', 'NFR', 'Rent payment', 'Close shift'];

export function RecordDialog({ dialog, db, full, account, organizationId, sites, onSave, onPassword, onSaved, onWelcome, onClose }: Props) {
  const { kind, expenseShift } = dialog;
  const row: Row = dialog.row || {};
  const manager = isManager(account);
  const [values, setValues] = useState<Row>(startEmpty.includes(kind) ? {} : kind === 'Product' ? { ...row, stock: undefined } : row);
  // Sent with the form, so pressing Save again after a dropped connection cannot add the same record twice.
  const [newId] = useState(() => crypto.randomUUID());
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const site: string = manager ? account.site : expenseShift ? dialog.site : values.site || dialog.site || sites[0];
  const product = (id: string): Row => db.products.find((p: Row) => p.id === id) || {};
  const atSite = (table: string): Row[] => db[table].filter((r: Row) => r.site === site && r.status !== 'Inactive');
  const shift = db.shifts.find((s: Row) => s.site === site && s.status === 'Open');
  const type: string = expenseShift ? 'Expense' : values.type || 'Expense';
  const onCredit = kind === 'Credit purchase' || (kind === 'Transaction' && type === 'Customer Credit Fuel Sale'), payment = kind === 'Transaction' && type === 'Customer Payment';
  // An admin's new price can be for several sites, each with its own shift.
  const forShift = intoShift.includes(kind) || (manager && kind === 'Price');
  const used = hasHistory(db, row.id);
  const fixedSite = !!row.id && ['Customer', 'Account', 'Facility', 'Nozzle'].includes(kind);

  function change(key: string, value: string) {
    setValues((current) => {
      const next = { ...current, [key]: value };
      const cleared = key === 'site' ? [...siteChoices, ...(onCredit ? ['product'] : [])] : key === 'type' && kind === 'Transaction' ? [...siteChoices, 'product', 'category', 'method', 'qty', 'rate', 'amount'] : key === 'customer' ? ['vehicle'] : key === 'organizationId' ? ['site'] : [];
      for (const name of cleared) delete next[name];
      // Each site has its own prices and its own next day.
      if (key === 'site' && kind === 'Open shift') for (const name of Object.keys(next)) if (name.startsWith('price') || name === 'businessDate') delete next[name];
      return next;
    });
  }

  function field(label: string, key: string, type = 'text', initial: string | number = '', options: { optional?: boolean; whole?: boolean; hint?: string; min?: string; max?: string; suggestions?: string[] } = {}) {
    const numeric = type === 'number';
    return (
      <label className="field">
        {t(label)}{options.optional && ' ' + t('(optional)')}
        <input name={key} type={type} list={options.suggestions?.length ? key + '-suggestions' : undefined} required={!options.optional} value={values[key] ?? initial} onChange={(e) => change(key, e.target.value)}
          min={numeric ? 0 : options.min} max={options.max} step={numeric ? (options.whole ? 1 : 'any') : undefined}
          minLength={type === 'password' && key !== 'current' ? 8 : undefined}
          autoComplete={type === 'password' ? (key === 'current' ? 'current-password' : 'new-password') : undefined} />
        {!!options.suggestions?.length && <datalist id={key + '-suggestions'}>{options.suggestions.map((text) => <option key={text} value={text} />)}</datalist>}
        {options.hint && <small className="helper">{t(options.hint)}</small>}
      </label>
    );
  }
  function select(label: string, key: string, choices: Option[], initial = '', empty = t('No {0} to choose from yet.', t(label).toLowerCase())) {
    const items = choices.map((choice) => (typeof choice === 'string' ? { id: choice, name: choice } : choice));
    const value = values[key] ?? initial;
    return (
      <label className="field">
        {t(label)}
        <Select name={key} required value={items.some((item) => item.id === value) ? String(value) : ''} onChange={(next) => change(key, next)} options={items} />
        {!items.length && <small className="helper">{t(empty)}</small>}
      </label>
    );
  }
  const fixed = (label: string, value: string) => <label className="field">{t(label)}<input readOnly value={value} /></label>;
  const siteField = () => manager || expenseShift || kind === 'Credit purchase' || fixedSite ? fixed('Site', fixedSite ? row.site : site) : select('Site', 'site', sites, site);
  const accountField = (label = 'Account', key = 'account') => select(label, key, atSite('accounts').map((a) => ({ id: a.id, name: a.name })), row[key], isManager(account) ? 'This site has no active account. Ask your admin to add one.' : 'This site has no active account. Add one under Accounts first.');
  const customerField = () => select('Customer', 'customer', atSite('customers').map((c) => ({ id: c.id, name: c.name })), row.customer, 'This site has no customers yet.');
  const notes = field('Notes', 'notes', 'text', '', { optional: true });
  const tankOptions = atSite('tanks').map((tank) => ({ id: tank.id, name: tank.name, note: product(tank.product).name || t('No fuel') }));

  /** A customer takes fuel, or packs, and pays later. The amount follows from the price. */
  function creditFields() {
    const items = creditChoices(db, shift).filter((c) => kind === 'Credit purchase' || c.product.category === 'Fuel'), chosen = items.find((c) => c.id === values.product), packs = chosen?.product.category === 'Lubricant';
    const vehicles: Row[] = db.customers.find((c: Row) => c.id === values.customer)?.vehicles || [];
    return <>{customerField()}
      {!!vehicles.length && <label className="field">{t('Vehicle')} {t('(optional)')}<Select name="vehicle" value={values.vehicle || ''} onChange={(next) => change('vehicle', next)} options={[{ id: '', name: t('No vehicle') }, ...vehicles.map((v) => ({ id: v.id, name: v.registration }))]} /></label>}
      {select('Product', 'product', items.map((c) => ({ id: c.id, name: c.product.name, note: c.product.category === 'Fuel' ? t('{0} per litre, {1} L not on credit yet', money(c.rate), number(c.left)) : t('{0} per pack, {1} in stock', money(c.rate), c.left) })), '', 'Record a meter reading in this shift first.')}
      {!items.some((c) => c.product.category === 'Fuel') && !!items.length && <p className="helper">{t('To sell fuel on credit, record a meter reading in this shift first.')}</p>}
      {field(packs ? 'Packs' : 'Litres', 'qty', 'number', '', { whole: packs })}
      <div className="form-summary">{t('Total: {0}', money((chosen?.rate || 0) * Number(values.qty || 0)))}</div>
      {!packs && field('Reference or invoice number', 'reference')}{notes}</>;
  }

  function transactionFields() {
    const method = values.method || 'Cash';
    const typeField = expenseShift
      ? <div className="form-summary">{t('Expense for the {0} shift', formatDate(shift?.date))}</div>
      : select('Type', 'type', choices(allowedTransactionTypes(account)), 'Expense');
    const reference = field('Reference or invoice number', 'reference');
    const payment = (methods = ['Cash', 'Bank']) => <>{select('Paid by', 'method', choices(methods), 'Cash')}{method !== 'Credit' && accountField()}</>;

    if (onCredit) return <>{siteField()}{typeField}{creditFields()}</>;
    if (type === 'Expense') {
      const category: string = values.category || '';
      const types = expenseGroups.flatMap((group) => choices(group.types).map((choice) => ({ ...choice, group: t(group.name) })));
      return <>{siteField()}{typeField}{select('Type of expense', 'category', types)}
        {field('What was it for?', 'party', 'text', '', { optional: !needsDescription(category), hint: expenseHints[category], suggestions: pastDescriptions(db, site, category) })}
        {field('Amount (PKR)', 'amount', 'number')}{reference}{notes}<p className="helper">{t('This comes off the sale of the shift, not off an account.')}</p></>;
    }
    if (type === 'Customer Payment') {
      return <>{siteField()}{typeField}{customerField()}{field('Day received', 'receivedOn', 'date', shift?.date ?? today(), { max: today() })}{field('Amount (PKR)', 'amount', 'number')}
        {accountField('Received into')}<p className="helper">{t('Money received into a cash account is added to cash in hand on that day.')}</p>{reference}{notes}</>;
    }
    if (type === 'Fuel Stock Receipt') {
      const deliveries = unbilledDeliveries(db, site), delivery = deliveries.find((r) => r.id === values.delivery);
      const waiting = deliveries.map((r) => ({ id: r.id, name: t('{0}, {1} L', r.productName, number(r.qty)), note: t('{0}, into {1}', formatDate(r.date), r.tankName) }));
      return <>{siteField()}{typeField}{select('Delivery', 'delivery', [...waiting, { id: 'new', name: t('Not received yet, add to stock now') }], waiting.length ? '' : 'new')}
        {field('Supplier', 'party')}{!delivery && <>{select('Tank', 'tank', tankOptions)}{field('Litres received', 'qty', 'number')}</>}{field('Purchase price per litre (PKR)', 'rate', 'number')}
        <div className="form-summary">{t('Total: {0}', money(Number(delivery?.qty ?? values.qty ?? 0) * Number(values.rate || 0)))}</div>{payment(['Cash', 'Bank', 'Credit'])}{reference}{notes}</>;
    }
    return <>{siteField()}{typeField}
      {field(type === 'Supplier Payment' ? 'Supplier' : 'Description', 'party')}
      {field('Amount (PKR)', 'amount', 'number')}{payment()}{type === 'Transfer' && accountField('Move to account', 'destination')}{reference}{notes}</>;
  }

  function userFields() {
    const role = row.role || values.role || 'Operation Manager';
    const organizations: Row[] = full.organizations.filter((o: Row) => o.status === 'Active');
    const chosen = row.organizationId || values.organizationId || organizationId;
    // Every organization's sites, not only the one that is open now.
    const siteNames = full.settings.filter((s: Row) => s.organizationId === chosen && s.status !== 'Inactive').map((s: Row) => s.site);
    return <>{field('Full name', 'name')}{field('Email', 'email', 'email')}{field('Phone', 'phone', 'tel')}
      {row.id ? fixed('Role', t(roleName(row.role))) : select('Role', 'role', ['Portal Admin', 'Operation Manager'].map((id) => ({ id, name: t(roleName(id)) })), 'Operation Manager')}
      {row.id ? fixed('Organization', full.organizations.find((o: Row) => o.id === row.organizationId)?.name || '—') : select('Organization', 'organizationId', organizations.map((o) => ({ id: o.id, name: o.name })), chosen)}
      {role === 'Operation Manager' && select('Site', 'site', siteNames, row.site)}
      {!error && !row.id && role === 'Operation Manager' && !!chosen && !full.users.some((u: Row) => u.organizationId === chosen && u.role === 'Portal Admin' && u.status === 'Active')
        && <p role="alert" className="form-error">{t('Add an admin first. This organization has no active admin, so a site manager cannot be added yet.')}</p>}
      {row.id && select('Status', 'status', choices(['Active', 'Inactive']), row.status)}
      {row.id ? field('New password', 'password', 'password', '', { optional: true, hint: 'Leave this blank to keep the current password.' })
        : <p className="helper">{t('They get an email with a private link to choose their own password.')}</p>}</>;
  }

  function priceFields() {
    // Managers change their own site. Admins choose one site or all of them, starting from the site on screen.
    const choose = !manager && sites.length > 1;
    const where: string = manager ? site : choose ? values.priceSite || (sites.includes(dialog.site || '') ? dialog.site : 'All Sites') : 'All Sites';
    const open: Row[] = db.nozzles.filter((n: Row) => n.product === row.id && (where === 'All Sites' || n.site === where) && n.status === 'Active' && db.shifts.some((s: Row) => s.site === n.site && s.status === 'Open'));
    return <><div className="form-summary"><strong>{row.name}</strong><p>{t('Now {0}. The new price starts as soon as you save.', priceText(row, where))}</p></div>
      {manager ? fixed('Site', site) : choose && select('Site', 'priceSite', [{ id: 'All Sites', name: t('All sites') }, ...sites], where)}
      {field('New price (PKR)', 'newprice', 'number')}{field('Reason', 'notes')}
      {!!open.length && <><h3>{t('Meter readings right now')}</h3><p className="helper">{t('Fuel sold before these readings stays at the old price.')}</p>
        {open.map((n) => {
          const current = db.shifts.find((s: Row) => s.site === n.site && s.status === 'Open');
          const last = db.meters.filter((r: Row) => r.nozzle === n.id && r.shift === current.id).at(-1);
          return <div key={n.id}>{field(n.site + ' · ' + n.name, 'snap_' + n.id, 'number', last?.closing ?? n.opening)}</div>;
        })}</>}</>;
  }

  function openShiftFields() {
    const fuels = fuelSales(db, site, []).map((f) => product(f.id));
    // A manager can only pick the day that is due. An admin may skip days, for example after a closure.
    const next = nextShiftDate(db, site), last = db.shifts.find((s: Row) => s.site === site)?.date, day = values.businessDate ?? next ?? today();
    return <>{siteField()}{field('Shift date', 'businessDate', 'date', next ?? today(), { min: manager ? next : last, max: manager ? next ?? today() : today(),
      hint: next && t('The last shift was for {0}, so the next one is for {1}.', formatDate(last), formatDate(next)) })}
      {day < today() && <p className="info-box">{t('You are opening a past day. Everything you enter is saved to {0}, not to today. Enter that day\'s price and readings.', formatDate(day))}</p>}
      {!!fuels.length && <>
        <div className="form-summary"><strong>{t('Prices now')}</strong>{fuels.map((p) => <p key={p.id}>{p.name}: {money(priceAt(p, site))}</p>)}</div>
        {select('Has the price changed?', 'priceChanged', [{ id: 'no', name: t('No, keep the old price') }, { id: 'yes', name: t('Yes, enter the new price') }])}
        {values.priceChanged === 'yes' && <>{fuels.map((p) => <div key={p.id}>{field(t('New price of {0} (PKR)', p.name), 'price_' + p.id, 'number', priceAt(p, site))}</div>)}
          <p className="helper">{t('The whole shift sells at the new price, at {0} only. Leave a fuel as it is if its price is the same.', site)}</p></>}
      </>}
      <p className="helper">{t('Opening meters and tank stock are carried over from the last closed shift.')}</p></>;
  }

  function deleteShiftFields() {
    const contents = shiftContents(db, row), asking = kind === 'Ask to delete shift';
    return <><div className="form-summary"><strong>{row.site}</strong><p>{t('Shift for {0}, {1}', formatDate(row.date), t(String(row.status).toLowerCase()))}</p></div>
      {contents.length ? <><h3>{t('In this shift')}</h3><Details items={contents} /></> : <p>{t('Nothing has been entered in this shift.')}</p>}
      {field('Reason', 'notes', 'text', '', { optional: true })}
      <p className="helper">{asking ? t('Nothing changes until your admin deletes the shift.') : t('All of this stops counting, and balances, meters and tank stock go back to what they were before the shift. A price changed when it opened stays. The Super Admin can still see the shift in Shift History.')}</p></>;
  }

  function closeShiftFields() {
    const { nozzles, tanks } = closingChecklist(db, row);
    const items = [...nozzles.map((n) => ({ ...n, name: t('{0} final reading', n.name) })), ...tanks.map((tank) => ({ ...tank, name: t('{0} dip', tank.name) }))];
    return <><div className="form-summary"><strong>{row.site}</strong><p>{t('Shift for {0}', formatDate(row.date))}</p></div>
      {items.map((item) => <div className="check-row" key={item.id}>{item.done ? <Check size={17} /> : <Clock size={17} />} {item.name} <Badge>{item.done ? 'Done' : 'Missing'}</Badge></div>)}
      {notes}<p className="helper">{t('Once the shift is closed its readings, dips and transactions are locked.')}</p></>;
  }

  function fields() {
    switch (kind) {
      case 'User': return userFields();
      case 'Price': return priceFields();
      case 'Transaction': return transactionFields();
      case 'Credit purchase': return <>{siteField()}{creditFields()}</>;
      case 'Close shift': return closeShiftFields();
      case 'Organization': return <>{field('Organization name', 'name')}{row.id ? select('Status', 'status', choices(['Active', 'Inactive']), row.status) : field('First site name', 'siteName')}</>;
      case 'Site': return <>{row.id ? fixed('Site name', row.name) : field('Site name', 'site')}{field('Address', 'address', 'text', '', { optional: true })}
        {field('Shift opening time', 'start', 'time', '07:00', { hint: 'A shift lasts 24 hours. A new time applies from the next shift.' })}
        {!row.id && <p className="helper">{t('After saving, add its Site Manager under User Management.')}</p>}</>;
      case 'Profile': return <>{field('Full name', 'name')}{field('Email', 'email', 'email')}{field('Phone', 'phone', 'tel', '', { optional: true })}</>;
      case 'Password': return <>{field('Current password', 'current', 'password')}{field('New password', 'password', 'password', '', { hint: 'At least 8 characters.' })}{field('New password again', 'confirm', 'password')}</>;
      case 'Reset password': return <><div className="form-summary"><strong>{row.name}</strong><p>{ltr(row.email)}</p></div>{field('New password', 'password', 'password', '', { hint: 'At least 8 characters.' })}{field('New password again', 'confirm', 'password')}
        <p className="helper">{t('The old password stops working. Tell {0} the new one yourself.', row.name)}</p>
        {isSuperAdmin(account) && row.status === 'Active' && <p className="helper">{t('Not signed in yet?')}{' '}<button type="button" className="text-button" onClick={() => onWelcome(row.id)}>{t('Send the welcome email again')}</button></p>}</>;
      case 'Product': {
        const lubricant = row.id ? row.category === 'Lubricant' : values.type === 'Lubricant';
        return <>{field('Product name', 'name')}{field('Product code', 'code')}{row.id ? fixed('Type', t(row.fuelType || row.category)) : select('Type', 'type', choices(['Petrol', 'Diesel', 'HOBC', 'Lubricant']), 'Petrol')}
          {row.id ? <div className="form-summary">{t('Price: {0}. Use Change price to update it.', priceText(row))}</div> : field('Selling price (PKR)', 'price', 'number')}
          {lubricant && <>{field('Brand', 'brand', 'text', '', { optional: true })}{field('Pack size', 'pack')}{!!sites.length && <>{select('Stock at site', 'site', sites, site)}
            {field('Packs in stock', 'stock', 'number', siteStock(row, site), { whole: true, hint: row.id ? t('A different number is saved as a stock correction.') : undefined })}</>}</>}{notes}</>;
      }
      case 'Customer': return <>{field('Company or customer name', 'name')}{field('Contact person', 'contact')}{field('Phone', 'phone', 'tel')}{siteField()}
        {field('Credit limit (PKR)', 'limit', 'number', 500000)}{!row.id && field('Amount already owed (PKR)', 'opening', 'number', 0)}{field('Days to pay', 'terms', 'number', 30, { whole: true })}{notes}</>;
      case 'Vehicle': return <>{field('Registration number', 'registration')}{select('Vehicle type', 'type', choices(['Truck', 'Bus', 'Van', 'Car', 'Motorcycle']), 'Truck')}{field('Driver', 'driver', 'text', '', { optional: true })}{field('Driver phone', 'phone', 'tel', '', { optional: true })}</>;
      case 'Account': return <>{field('Account name', 'name')}{select('Type', 'type', choices(['Cash', 'Bank']), 'Cash')}
        {values.type === 'Bank' && <>{field('Bank', 'bank')}{field('Account number or IBAN', 'number')}</>}{siteField()}{!row.id && field('Opening balance (PKR)', 'opening', 'number', 0)}</>;
      case 'Facility': return <>{field('Facility name', 'name')}{select('Type', 'type', choices(['Car Wash', 'Mart', 'Tire Shop', 'Kulfi Shop', 'Other']), row.type)}{siteField()}
        {field('Tenant', 'tenant', 'text', '', { optional: true })}{field('Monthly rent (PKR)', 'rent', 'number', 0)}{field('Agreement starts', 'start', 'date', today())}
        {field('Agreement ends', 'end', 'date', addDays(today(), 365))}{field('Rent due day of the month', 'due', 'number', 5, { whole: true })}{notes}</>;
      case 'Nozzle': {
        // An admin can move a nozzle during a shift. What it recorded in that shift goes with it.
        const newTank = !manager && row.id && values.tank !== row.tank && db.tanks.find((tank: Row) => tank.id === values.tank);
        const moves = newTank && db.meters.some((r: Row) => r.nozzle === row.id && r.shift === shift?.id && r.status !== 'Void');
        return <>{field('Nozzle name', 'name')}{siteField()}{select('Tank', 'tank', tankOptions, row.tank, 'This site has no tanks. Add a tank first.')}
        {used ? fixed('Opening meter', number(row.opening)) : field('Opening meter', 'opening', 'number', 0)}<p className="helper">{t('The nozzle sells whatever fuel is in its tank.')}</p>
        {moves && <div className="form-summary"><p>{t('This nozzle already has a reading in the open shift. It moves to {0} too, and its litres come out of that tank.', newTank.name)}</p>
          {newTank.product !== row.product && <p>{t('The litres count as {0}, at {1} per litre.', product(newTank.product).name, money(priceAt(product(newTank.product), row.site)))}</p>}</div>}</>;
      }
      case 'Reading': {
        const last: Row | undefined = db.meters.filter((r: Row) => r.nozzle === row.id && r.shift === shift?.id && r.status !== 'Void').at(-1);
        return <><div className="form-summary"><strong>{row.name} · {product(row.product).name}</strong><p>{t('Opening meter: {0}', number(last?.opening ?? row.opening))}</p><p>{t('Rate: {0} per litre', money(last?.rate ?? priceAt(product(row.product), row.site)))}</p></div>
          {field('Closing meter', 'closing', 'number', last?.closing ?? row.opening)}{field('Testing litres', 'testing', 'number', last?.testing ?? 0)}</>;
      }
      case 'DIP': {
        const { expected, physical, dipMm } = tankLevels(db, row), measured = String(values.physical ?? physical ?? '');
        return <><div className="form-summary"><strong>{row.name} · {row.site}</strong><p>{t('Expected stock: {0} L', number(expected))}</p></div>
        {field('Dip (MM)', 'dipMm', 'number', dipMm ?? '')}{field('Measured stock (L)', 'physical', 'number', physical ?? '')}
        {measured !== '' && <GainLoss banner litres={Number(measured) - expected} />}{field('Reason for a difference', 'notes', 'text', '', { optional: true })}</>;
      }
      case 'Sale': {
        const chosen = product(values.product);
        const lubricants = db.products.filter((p: Row) => p.category === 'Lubricant' && p.status === 'Active');
        return <>{siteField()}{select('Product', 'product', lubricants.map((p: Row) => ({ id: p.id, name: p.name, note: t('{0}, {1} in stock', p.pack || t('Pack'), siteStock(p, site)) })))}{field('Packs sold', 'qty', 'number', 1, { whole: true })}
          {chosen.id && <div className="form-summary">{t('Total: {0}', money(priceAt(chosen, site) * Number(values.qty ?? 1)))}</div>}{select('Paid by', 'method', choices(['Cash', 'Bank', 'Credit']), 'Cash')}
          {values.method === 'Credit' && customerField()}{notes}<p className="helper">{t('This is added to the sale of the shift, not to an account.')}</p></>;
      }
      case 'NFR': return <>{siteField()}{select('Facility', 'facility', atSite('facilities').map((f) => ({ id: f.id, name: f.name })), '', 'This site has no facilities yet.')}{field('Month', 'period', 'month', (shift?.date ?? today()).slice(0, 7))}
        {field('Due date', 'due', 'date', shift?.date ?? today())}{field('Amount billed (PKR)', 'amount', 'number')}{field('Amount received now (PKR)', 'received', 'number', 0)}{Number(values.received) > 0 && accountField()}{notes}</>;
      case 'Rent payment': return <><div className="form-summary">{t('Still owed: {0}', money(row.amount - row.received))}</div>{field('Amount (PKR)', 'amount', 'number')}{accountField()}</>;
      case 'Fuel order': return <><div className="form-summary"><strong>{product(row.product).name}</strong><p>{site}</p></div><input type="hidden" name="product" value={row.product} />
        {field('Day', 'date', 'date', '', { min: firstPlanDay(db, site, today()), max: addDays(today(), 60) })}{field('Litres to order', 'qty', 'number', '', { hint: 'Enter 0 to take the order away.' })}
        <p className="helper">{t('A planned order does not change tank stock. Stock goes up when the delivery is received.')}</p></>;
      case 'Open shift': return openShiftFields();
      case 'Delete shift': case 'Ask to delete shift': return deleteShiftFields();
      case 'Decline deletion': return <><p>{t('{0} asked to delete the shift for {1} at {2}. The shift stays as it is.', row.by, formatDate(row.date), row.site)}</p>{field('Reason', 'notes', 'text', '', { optional: true, hint: 'Your manager sees this.' })}</>;
      case 'Reopen': return <>{field('Reason for reopening', 'notes')}<p className="helper">{t('Only the latest shift at a site can be reopened.')}</p></>;
      case 'Void': return <><p>{t('{0} of {1}, reference {2}. Voiding takes it out of every balance and report.', t(row.type), money(row.amount), row.reference)}</p>{field('Reason for voiding', 'notes')}</>;
      default: return null;
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const entered = Object.fromEntries(new FormData(event.currentTarget)) as Row;
      if ('confirm' in entered && entered.password !== entered.confirm) throw Error(t('The two new passwords do not match.'));
      if (entered.priceChanged === 'yes' && Object.keys(entered).every((key) => !key.startsWith('price_') || Number(entered[key]) === priceAt(product(key.slice(6)), site)))
        throw Error(t('These are all the old prices. Enter the new price, or choose "No, keep the old price".'));
      if (kind === 'Password') {
        await onPassword(entered.current, entered.password);
        return onSaved(kind, account.id, false);
      }
      // A vehicle is added to its customer.
      const target = withoutRow.includes(kind) ? undefined : kind === 'Vehicle' ? row.customer : row.id;
      let form = kind;
      if (onCredit) {
        // Packs on credit are a lubricant sale. Fuel is a credit sale at the price that was picked.
        const [productId, rate] = String(entered.product).split('|');
        form = rate ? 'Transaction' : 'Sale';
        Object.assign(entered, { product: productId }, rate ? { type: 'Customer Credit Fuel Sale', rate } : { method: 'Credit' });
      }
      if (payment) entered.method = db.accounts.find((a: Row) => a.id === entered.account)?.type;
      const id = await onSave(form, { site, ...entered, confirm: undefined, row: target, newId, expenseShift, ...(kind === 'Product' && { stockWas: siteStock(row, site) }) });
      onSaved(kind, id, !target, payment ? (entered.receivedOn !== today() ? entered.receivedOn : undefined) : forShift && shift && shift.date !== today() ? shift.date : undefined);
    } catch (problem) {
      setError((problem as Error).message || t('This could not be saved. Try again.'));
      setSaving(false);
    }
  }

  const title = kind === 'Transaction' && expenseShift ? 'Add expense' : titles[kind] || (row.id ? 'Edit ' : 'Add ') + kind.toLowerCase();
  return (
    <Drawer title={title} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="drawer-body">{forShift && !payment && <PastDayNote db={db} shift={shift} />}{fields()}<FormError>{error}</FormError></div>
        <div className="drawer-footer">
          <button type="button" className="button" onClick={onClose}>{t('Cancel')}</button>
          <button className="button primary" type="submit" disabled={saving}>{saving ? t('Saving…') : t(submitLabels[kind] || 'Save')}</button>
        </div>
      </form>
    </Drawer>
  );
}
