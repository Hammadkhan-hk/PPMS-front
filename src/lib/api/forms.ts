import { newId, today } from '@/lib/utils';
import { balance, liters, money, number, outstanding, revenue, type Row } from './model';
import { hasHistory, siteStock } from './manager';
import { tankLevels } from './operations';
import { createCredential, passwordMatches } from './passwords';
import { allowedTransactionTypes, canManageUser, canUse } from './permissions';

/** A problem the person can fix. The dialog shows its message as it is. */
export class FormError extends Error {}
const check: (ok: unknown, message: string) => asserts ok = (ok, message) => {
  if (!ok) throw new FormError(message);
};

export type FormRequest = {
  kind: string;
  /** The records this account is allowed to see. */
  db: Row;
  /** Every record, used only to check that names and emails are not already taken. */
  full: Row;
  account: Row;
  organizationId?: string;
  row: Row;
  values: Row;
  site?: string;
  /** Set when an expense is added from the cash and credit screen. */
  expenseShift?: string;
};
type Context = FormRequest & {
  next: Row;
  shift?: Row;
  /** Common fields for a record posted to the open shift. */
  posted: Row;
  text: (key: string) => string;
  amount: (key: string) => number;
  /** Adds a record, or updates the one being edited, and returns it. */
  put: (table: string, data: Row) => Row;
};

const needsOpenShift = new Set(['Reading', 'DIP', 'Sale', 'NFR', 'Rent payment', 'Transaction', 'Void']);

const sameText = (a: unknown, b: unknown) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
const byId = (rows: Row[], id: unknown) => rows.find((r) => r.id === id);
const openShift = (db: Row, site?: string): Row | undefined => db.shifts.find((s: Row) => s.site === site && s.status === 'Open');
const readingsFor = (db: Row, nozzle: string, shift?: string): Row[] => db.meters.filter((r: Row) => r.nozzle === nozzle && r.shift === shift && r.status !== 'Void');

function accountAt({ next, values, posted }: Context, key: string): Row {
  const account = byId(next.accounts, values[key]);
  check(account && account.site === posted.site && account.status === 'Active', 'Choose an active account at this site.');
  return account;
}

function customerAt({ next, values, posted }: Context): Row {
  const customer = byId(next.customers, values.customer);
  check(customer && customer.site === posted.site && customer.status !== 'Inactive', 'Choose an active customer at this site.');
  return customer;
}

function checkEmailIsFree(full: Row, email: string, ownId?: string) {
  check(email, 'Enter an email address.');
  check(!full.users.some((user: Row) => user.id !== ownId && sameText(user.email, email)), 'Another account already uses this email.');
}

function checkSiteNameIsFree(full: Row, name: string, ownId?: string) {
  check(name, 'Enter a site name.');
  check(!full.settings.some((setting: Row) => setting.id !== ownId && sameText(setting.site, name)), 'A site with this name already exists. Choose a different name.');
}

const handlers: Record<string, (form: Context) => Row | void | Promise<Row | void>> = {
  Organization({ next, full, row, text, put }) {
    const name = text('name');
    check(name, 'Enter an organization name.');
    check(!full.organizations.some((org: Row) => org.id !== row.id && sameText(org.name, name)), 'An organization with this name already exists.');
    if (row.id) return put('organizations', { name, status: text('status') || row.status });

    const site = text('siteName');
    checkSiteNameIsFree(full, site);
    const organization = put('organizations', { name, status: 'Active' });
    next.settings.unshift({ id: newId('SITE'), name: site, site, organizationId: organization.id, address: '', start: '07:00', status: 'Active' });
    return organization;
  },

  Site({ full, row, text, put, organizationId }) {
    const site = row.id ? row.site : text('site');
    checkSiteNameIsFree(full, site, row.id);
    return put('settings', { name: site, site, address: text('address'), start: text('start') || '07:00', organizationId: row.organizationId || organizationId, status: row.status || 'Active' });
  },

  async User({ next, full, row, text, values }) {
    const role = row.id ? row.role : text('role');
    check(['Portal Admin', 'Operation Manager'].includes(role), 'Choose a role.');
    const email = text('email').toLowerCase();
    checkEmailIsFree(full, email, row.id);

    const organizationId = row.id ? row.organizationId : text('organizationId');
    check(organizationId, 'Choose an organization for this account.');
    const site = role === 'Operation Manager' ? text('site') : undefined;
    check(role !== 'Operation Manager' || full.settings.some((s: Row) => s.site === site && s.organizationId === organizationId), 'Choose a site in this organization.');

    check(row.id || values.password, 'Enter a password for this account.');
    const credential = values.password ? await createCredential(String(values.password)) : row.credential;
    const details = { name: text('name'), email, phone: text('phone'), site, credential, status: text('status') || row.status || 'Active' };
    if (row.id) return Object.assign(byId(next.users, row.id)!, details);
    const user = { id: 'U-' + crypto.randomUUID(), role, organizationId, ...details };
    next.users.unshift(user);
    return user;
  },

  Profile({ next, full, account, text }) {
    const email = text('email').toLowerCase();
    checkEmailIsFree(full, email, account.id);
    return Object.assign(byId(next.users, account.id)!, { name: text('name'), email, phone: text('phone') });
  },

  async Password({ next, account, values }) {
    check(await passwordMatches(String(values.current || ''), account.credential), 'Your current password is not correct.');
    check(values.password === values.confirm, 'The two new passwords do not match.');
    return Object.assign(byId(next.users, account.id)!, { credential: await createCredential(String(values.password || '')) });
  },

  async 'Reset password'({ next, account, row, values }) {
    const user = byId(next.users, row.id);
    check(user && canManageUser(account, user), 'You cannot change this account.');
    check(values.password === values.confirm, 'The two new passwords do not match.');
    return Object.assign(user, { credential: await createCredential(String(values.password || '')) });
  },

  Product({ next, row, text, amount, put, organizationId, db }) {
    const code = text('code'), category = row.id && hasHistory(db, row.id) ? row.category : text('category') || 'Fuel';
    check(!next.products.some((p: Row) => p.organizationId === organizationId && p.id !== row.id && sameText(p.code, code)), 'A product with this code already exists.');
    const price = row.id ? row.price : amount('price');
    check(price > 0, 'Enter a price greater than zero.');
    const lubricant = category === 'Lubricant' ? { brand: text('brand'), pack: text('pack'), stock: amount('stock') } : { stock: 0 };
    return put('products', { name: text('name'), code, category, price, ...lubricant, notes: text('notes'), organizationId, status: row.status || 'Active' });
  },

  Price(form) {
    const { next, row, values, text, amount, organizationId } = form;
    const product = byId(next.products, row.id)!;
    const price = amount('newprice');
    check(price > 0, 'Enter a price greater than zero.');
    // Fuel already sold in an open shift stays at the old rate. The new rate starts from the meter reading given here.
    for (const nozzle of next.nozzles.filter((n: Row) => n.product === row.id && n.status === 'Active')) {
      const shift = openShift(next, nozzle.site);
      if (!shift) continue;
      const last = readingsFor(next, nozzle.id, shift.id).at(-1);
      const reading = Number(values['snap_' + nozzle.id]);
      check(Number.isFinite(reading) && reading >= (last?.closing ?? nozzle.opening), `The reading for ${nozzle.name} at ${nozzle.site} cannot be below its current meter.`);
      const segment = { site: nozzle.site, organizationId, date: shift.date, shift: shift.id, nozzle: nozzle.id, tank: nozzle.tank, product: row.id, testing: 0 };
      if (last) Object.assign(last, { closing: reading, final: true });
      else next.meters.push({ ...segment, id: newId('M'), opening: nozzle.opening, closing: reading, rate: product.price, final: true });
      next.meters.push({ ...segment, id: newId('M'), opening: reading, closing: reading, rate: price, final: false });
    }
    next.priceHistory.unshift({ id: newId('PH'), product: row.id, organizationId, old: product.price, price, at: new Date().toLocaleString('en-GB'), reason: text('notes') });
    product.price = price;
    return product;
  },

  Customer({ row, db, text, amount, put, posted }) {
    return put('customers', {
      name: text('name'), contact: text('contact'), phone: text('phone'), limit: amount('limit'), terms: amount('terms'), notes: text('notes'),
      site: hasHistory(db, row.id) ? row.site : posted.site, organizationId: row.organizationId || posted.organizationId,
      opening: row.id ? row.opening : amount('opening'), vehicles: row.vehicles || [], status: row.status || 'Active',
    });
  },

  Vehicle({ next, row, text }) {
    const customer = byId(next.customers, row.customer);
    check(customer, 'This customer no longer exists.');
    const registration = text('registration');
    check(!next.customers.some((c: Row) => c.vehicles.some((v: Row) => sameText(v.registration, registration))), 'This vehicle is already registered.');
    customer.vehicles.push({ id: newId('V'), registration, type: text('type'), driver: text('driver'), phone: text('phone') });
    return customer;
  },

  Account({ row, db, text, amount, put, posted }) {
    return put('accounts', {
      name: text('name'), type: text('type'), bank: text('bank'), number: text('number'),
      site: hasHistory(db, row.id) ? row.site : posted.site, organizationId: row.organizationId || posted.organizationId,
      opening: row.id ? row.opening : amount('opening'), status: row.status || 'Active',
    });
  },

  Facility({ row, db, text, amount, put, posted }) {
    const start = text('start'), end = text('end'), due = amount('due'), tenant = text('tenant');
    check(!end || end >= start, 'The agreement cannot end before it starts.');
    check(Number.isInteger(due) && due >= 1 && due <= 31, 'The rent due day must be between 1 and 31.');
    return put('facilities', {
      name: text('name'), type: text('type'), tenant, rent: amount('rent'), start, end, due, notes: text('notes'),
      site: hasHistory(db, row.id) ? row.site : posted.site, organizationId: row.organizationId || posted.organizationId,
      status: row.status === 'Inactive' ? 'Inactive' : tenant ? 'Occupied' : 'Vacant',
    });
  },

  Nozzle({ next, row, db, text, amount, put, posted }) {
    const used = hasHistory(db, row.id), site = used ? row.site : posted.site;
    const tank = byId(next.tanks, text('tank'));
    check(tank && tank.site === site, 'Choose a tank at this site.');
    check(tank.id === row.tank || !readingsFor(db, row.id, openShift(db, site)?.id).length, 'Close the current shift before moving this nozzle to another tank.');
    return put('nozzles', { name: text('name'), site, tank: tank.id, product: tank.product, opening: used ? row.opening : amount('opening'), organizationId: row.organizationId || posted.organizationId, status: row.status || 'Active' });
  },

  Reading({ next, shift, row, amount, posted }) {
    const nozzle = byId(next.nozzles, row.id), tank = byId(next.tanks, nozzle?.tank);
    check(nozzle && tank, 'This nozzle is no longer linked to a tank.');
    const last = readingsFor(next, nozzle.id, shift!.id).at(-1);
    const opening = last?.opening ?? nozzle.opening, closing = amount('closing'), testing = amount('testing');
    check(closing >= opening, 'The closing meter cannot be below the opening meter.');
    check(testing <= closing - opening, 'Testing litres cannot be more than the litres pumped.');

    const sold = closing - opening - testing;
    const available = tankLevels(next, tank).expected + (last ? liters(last) : 0);
    check(sold <= available, `This is more than the ${number(available)} L left in ${tank.name}. Check the reading, or record the delivery first.`);
    const onCredit = next.transactions.filter((t: Row) => last && t.meter === last.id && t.status !== 'Void').reduce((n: number, t: Row) => n + (t.qty || 0), 0);
    check(sold >= onCredit, `${number(onCredit)} L from this reading is already sold on credit, so it cannot go below that.`);

    if (last) return Object.assign(last, { closing, testing, final: true });
    const reading = { ...posted, id: newId('M'), nozzle: nozzle.id, tank: tank.id, product: nozzle.product, opening, closing, testing, rate: byId(next.products, nozzle.product)?.price || 0, final: true };
    next.meters.push(reading);
    return reading;
  },

  DIP({ next, shift, row, text, amount }) {
    const physical = amount('physical');
    check(physical <= row.capacity, 'This is more than the tank can hold.');
    check(Math.abs(physical - tankLevels(next, row).expected) <= 50 || text('notes'), 'The dip is more than 50 L away from the expected stock. Add a reason.');
    shift!.dips = { ...shift!.dips, [row.id]: physical };
    return row;
  },

  Sale(form) {
    const { next, values, text, amount, posted } = form;
    const product = byId(next.products, values.product), qty = amount('qty'), credit = values.method === 'Credit';
    check(product && product.category === 'Lubricant' && product.status === 'Active', 'Choose a product.');
    check(Number.isInteger(qty) && qty > 0, 'Enter a whole number of packs.');
    check(qty <= product.stock, `Only ${product.stock} in stock.`);
    const customer = credit ? customerAt(form) : null;
    check(!customer || outstanding(next, customer) + qty * product.price <= customer.limit, 'This sale would take the customer over their credit limit.');
    const account = credit ? null : accountAt(form, 'account').id;
    product.stockBySite = { ...product.stockBySite, [posted.site]: Math.max(0, siteStock(next, posted.site, product.id) - qty) };
    product.stock -= qty;
    const sale = { ...posted, id: newId('SALE'), product: product.id, qty, rate: product.price, method: text('method') || 'Cash', customer: customer?.id ?? null, account, notes: text('notes') };
    next.sales.unshift(sale);
    return sale;
  },

  NFR(form) {
    const { next, values, text, amount, posted } = form;
    const facility = byId(next.facilities, values.facility), billed = amount('amount'), received = amount('received'), period = text('period');
    check(facility && facility.site === posted.site && facility.status !== 'Inactive', 'Choose a facility at this site.');
    check(!next.nfr.some((r: Row) => r.facility === facility.id && r.period === period && r.status !== 'Void'), 'This facility is already billed for that month.');
    check(billed > 0, 'Enter an amount greater than zero.');
    check(received <= billed, 'The amount received cannot be more than the amount billed.');
    const entry = { ...posted, id: newId('NFR'), facility: facility.id, period, due: text('due'), amount: billed, received, account: accountAt(form, 'account').id, notes: text('notes') };
    next.nfr.unshift(entry);
    return entry;
  },

  'Rent payment'(form) {
    const entry = byId(form.next.nfr, form.row.id)!, paid = form.amount('amount');
    check(paid > 0 && paid <= entry.amount - entry.received, `Enter an amount up to ${money(entry.amount - entry.received)}.`);
    const account = accountAt(form, 'account').id;
    check(account === entry.account || !entry.received, 'Earlier payments for this rent went into another account. Use the same one.');
    return Object.assign(entry, { received: entry.received + paid, account });
  },

  Transaction(form) {
    const { next, db, values, text, amount: read, posted, expenseShift } = form;
    const shift = form.shift!, type = expenseShift ? 'Expense' : text('type') || 'Expense', reference = text('reference');
    check(allowedTransactionTypes(form.account).includes(type), 'Your account cannot add this type of transaction.');
    const record: Row = { ...posted, id: newId('TX'), type, reference, party: text('party'), notes: text('notes') };
    const transactions: Row[] = next.transactions.filter((t: Row) => t.status !== 'Void');

    if (type === 'Fuel Stock Receipt') {
      const tank = byId(next.tanks, values.tank), qty = read('qty'), rate = read('rate');
      check(tank && tank.site === posted.site, 'Choose a tank at this site.');
      check(qty > 0 && rate > 0, 'Enter the quantity delivered and the purchase price.');
      check(tankLevels(next, tank).expected + qty <= tank.capacity, 'This delivery is more than the tank can hold.');
      Object.assign(record, { tank: tank.id, qty, rate, amount: qty * rate });
    } else if (type === 'Customer Credit Fuel Sale') {
      const meter = next.meters.find((m: Row) => m.id === values.meter && m.shift === shift.id), qty = read('qty');
      check(meter, 'Choose a meter reading from the open shift.');
      const used = transactions.filter((t) => t.meter === meter.id).reduce((n, t) => n + (t.qty || 0), 0);
      check(qty > 0 && qty <= liters(meter) - used, `Enter litres up to ${number(liters(meter) - used)}, the amount left on this reading.`);
      Object.assign(record, { meter: meter.id, vehicle: values.vehicle || null, qty, rate: meter.rate, amount: qty * meter.rate });
    } else {
      record.amount = read('amount');
    }
    const amount: number = record.amount;
    check(amount > 0, 'Enter an amount greater than zero.');

    if (type === 'Fuel Collection' || type === 'Customer Credit Fuel Sale') {
      const inShift = (r: Row) => r.shift === shift.id && r.status !== 'Void';
      const fuel = next.meters.filter(inShift).reduce((n: number, r: Row) => n + revenue(r), 0);
      const collected = transactions.filter((t) => inShift(t) && ['Fuel Collection', 'Customer Credit Fuel Sale'].includes(t.type)).reduce((n, t) => n + t.amount, 0);
      check(collected + amount <= fuel, `Collections and credit sales cannot be more than this shift's fuel revenue. ${money(Math.max(0, fuel - collected))} is left.`);
    }
    const taken = form.full.transactions.some((t: Row) => t.organizationId === posted.organizationId && t.status !== 'Void' && sameText(t.reference, reference));
    check(reference && !taken, 'This reference is already used. Enter a different one.');

    if (type === 'Customer Payment' || type === 'Customer Credit Fuel Sale') {
      const customer = customerAt(form), owed = outstanding(db, customer);
      check(type !== 'Customer Payment' || amount <= owed, `The customer owes ${money(owed)}. A payment cannot be more than that.`);
      check(type !== 'Customer Credit Fuel Sale' || owed + amount <= customer.limit, 'This would take the customer over their credit limit.');
      Object.assign(record, { customer: customer.id, party: customer.name });
    }
    const onCredit = type === 'Customer Credit Fuel Sale' || (type === 'Fuel Stock Receipt' && values.method === 'Credit');
    record.method = onCredit ? 'Credit' : text('method') || 'Cash';
    record.account = null;
    if (!onCredit) {
      const account = accountAt(form, 'account');
      record.account = account.id;
      if (['Expense', 'Supplier Payment', 'Transfer', 'Fuel Stock Receipt'].includes(type)) {
        check(balance(db, account) >= amount, `${account.name} only has ${money(balance(db, account))}.`);
      }
    }
    if (type === 'Transfer') {
      record.destination = accountAt(form, 'destination').id;
      check(record.destination !== record.account, 'Choose two different accounts.');
    }
    if (type === 'Supplier Payment') {
      const owed = transactions.filter((t) => sameText(t.party, record.party)).reduce((n, t) =>
        n + (t.type === 'Fuel Stock Receipt' && t.method === 'Credit' ? t.amount : t.type === 'Supplier Payment' ? -t.amount : 0), 0);
      check(amount <= owed, owed > 0 ? `You owe this supplier ${money(owed)}. A payment cannot be more than that.` : 'You have no unpaid credit purchases from this supplier.');
    }
    next.transactions.unshift(record);
    return record;
  },

  'Open shift'({ next, account, shift, text, posted }) {
    check(!shift, 'This site already has an open shift.');
    const setting = next.settings.find((s: Row) => s.site === posted.site), date = text('businessDate');
    check(setting, 'Choose a site.');
    check(date && date <= today(), 'The shift date cannot be in the future.');
    const previous = next.shifts.find((s: Row) => s.site === posted.site && s.status === 'Closed');
    check(!previous || date >= previous.date, `The last shift was for ${previous?.date}. Use that date or a later one.`);

    for (const nozzle of next.nozzles.filter((n: Row) => n.site === posted.site)) {
      const last = readingsFor(next, nozzle.id, previous?.id).at(-1);
      if (last) nozzle.opening = last.closing;
    }
    for (const tank of next.tanks.filter((t: Row) => t.site === posted.site)) {
      const dip = previous?.dips?.[tank.id];
      if (dip != null) tank.opening = dip;
    }
    const manager = account.role === 'Operation Manager' ? account : next.users.find((u: Row) => u.site === posted.site && u.role === 'Operation Manager' && u.status === 'Active');
    const opened = { id: newId('SH'), site: posted.site, organizationId: posted.organizationId, date, start: date + 'T' + (setting.start || '07:00'), status: 'Open', manager: (manager || account).name, dips: {}, notes: '' };
    next.shifts.unshift(opened);
    return opened;
  },

  'Close shift'({ next, row, text }) {
    const shift = byId(next.shifts, row.id);
    check(shift?.status === 'Open', 'This shift is already closed.');
    const { nozzles, tanks } = closingChecklist(next, shift);
    check(nozzles.every((n) => n.done), 'Record a final reading for every active nozzle first.');
    check(tanks.every((t) => t.done), 'Record a dip for every tank first.');
    return Object.assign(shift, { status: 'Closed', end: new Date().toISOString(), notes: text('notes') });
  },

  Reopen({ next, row, text }) {
    check(!openShift(next, row.site), 'Another shift is already open at this site.');
    check(next.shifts.find((s: Row) => s.site === row.site)?.id === row.id, 'Only the latest shift can be reopened.');
    check(text('notes'), 'Give a reason for reopening this shift.');
    return Object.assign(byId(next.shifts, row.id)!, { status: 'Open', end: undefined });
  },

  Void({ next, row, text }) {
    const record = byId(next.transactions, row.id);
    check(record && record.status !== 'Void', 'This transaction is already voided.');
    check(byId(next.shifts, record.shift)?.status === 'Open', "This transaction's shift is closed. Reopen the shift first.");
    check(text('notes'), 'Give a reason for voiding this transaction.');
    return Object.assign(record, { status: 'Void', voidReason: text('notes') });
  },
};

/** What still has to be recorded before a shift can close. */
export function closingChecklist(db: Row, shift: Row) {
  const inUse = (r: Row) => r.site === shift.site && r.status !== 'Inactive';
  return {
    nozzles: db.nozzles.filter(inUse).map((n: Row) => ({ id: n.id, name: n.name, done: !!readingsFor(db, n.id, shift.id).at(-1)?.final })) as { id: string; name: string; done: boolean }[],
    tanks: db.tanks.filter(inUse).map((t: Row) => ({ id: t.id, name: t.name, done: shift.dips?.[t.id] != null })) as { id: string; name: string; done: boolean }[],
  };
}

const auditLabels: Record<string, string> = {
  'Reset password': 'Set a new password for user',
  Price: 'Changed the price of product', Reading: 'Recorded meter reading', DIP: 'Recorded dip for tank', NFR: 'Billed rent',
  'Rent payment': 'Collected rent', Sale: 'Recorded lubricant sale', Transaction: 'Added transaction', Vehicle: 'Added a vehicle for customer',
  'Open shift': 'Opened shift', 'Close shift': 'Closed shift', Reopen: 'Reopened shift', Void: 'Voided transaction',
  Password: 'Changed the password of user', Profile: 'Updated profile of user',
};

/** Checks one submitted form and returns the changed workspace. Throws FormError when something needs correcting. */
export async function applyForm(request: FormRequest) {
  const { kind, account, row, values, db } = request;
  const manager = account.role === 'Operation Manager';
  check(canUse(account, kind), 'Your account cannot do this.');
  const handler = handlers[kind];
  check(handler, 'This form is not available.');

  const next = structuredClone(db);
  const site = manager ? account.site : request.expenseShift ? request.site : values.site || row.site || request.site;
  const shift = openShift(next, site);
  if (needsOpenShift.has(kind)) check(shift, 'Open a shift for this site first.');
  check(!request.expenseShift || shift?.id === request.expenseShift, 'This shift is no longer open. Choose the open shift and try again.');

  const organizationId = manager ? account.organizationId : request.organizationId;
  const result = await handler({
    ...request, next, shift, organizationId,
    posted: { date: shift?.date || today(), site, organizationId, shift: shift?.id, status: 'Posted' },
    text: (key) => String(values[key] ?? '').trim(),
    amount: (key) => {
      const value = Number(values[key] === '' ? NaN : values[key] ?? 0);
      check(Number.isFinite(value) && value >= 0, 'Enter a valid number in every amount field.');
      return value;
    },
    put: (table, data) => {
      const existing = row.id && byId(next[table], row.id);
      if (existing) return Object.assign(existing, data);
      const created = { id: newId(table.slice(0, 3).toUpperCase()), ...data };
      next[table].unshift(created);
      return created;
    },
  });
  const label = auditLabels[kind] || (row.id ? 'Updated ' : 'Added ') + kind.toLowerCase();
  const reason = String(values.notes || '').trim();
  return { next, record: result as Row, action: `${label} ${result?.id || ''}${reason ? ' · ' + reason : ''}` };
}

/** Switches a record between active and inactive. Facilities go back to occupied or vacant. */
export function toggleStatus(db: Row, table: string, id: string) {
  const next = structuredClone(db), record = byId(next[table], id)!;
  const active = record.status === 'Inactive';
  const inUse = (r: Row) => (r.status || 'Active') === 'Active';
  if (table === 'tanks' && !active) {
    const nozzles = next.nozzles.filter((n: Row) => n.tank === id && inUse(n));
    check(!nozzles.length, `Turn off ${nozzles.map((n: Row) => n.name).join(', ')} first. A tank cannot be turned off while a nozzle still sells from it.`);
  }
  if (table === 'nozzles' && active) check(inUse(byId(next.tanks, record.tank) || {}), 'Turn on the tank for this nozzle first.');
  record.status = !active ? 'Inactive' : table === 'facilities' ? (record.tenant ? 'Occupied' : 'Vacant') : 'Active';
  return { next, action: `${active ? 'Enabled' : 'Disabled'} ${record.name ? record.name + ' · ' : ''}${id}` };
}
