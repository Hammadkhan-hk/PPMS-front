import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(join(tmpdir(), 'ppms-forms-'));
const outfile = join(dir, 'app.mjs');
const names = ['forms', 'manager', 'model', 'operations', 'passwords', 'permissions', 'roles', 'sampleData'];
await build({
  stdin: { contents: names.map((n) => `export * from './src/lib/api/${n}';`).join('\n') + "\nexport { toCsv } from './src/lib/utils';", resolveDir: process.cwd(), loader: 'ts' },
  bundle: true, platform: 'node', format: 'esm', outfile, alias: { '@': './src' },
});
const app = await import(pathToFileURL(outfile));

const ORG = 'ORG-HASCOL10';
const day = '2026-12-01';
const workspace = app.seed();
workspace.settings.push({ id: 'S1', name: 'hascol10', site: 'hascol10', organizationId: ORG, start: '07:00', status: 'Active' });
app.addSampleData(workspace, day);
let full = app.migrateOrganizations(workspace);
full.organizations.push({ id: 'ORG-B', name: 'Other', status: 'Active' });
full.settings.push({ id: 'S2', name: 'clifton', site: 'clifton', organizationId: 'ORG-B', status: 'Active' });
const admin = { id: 'U-PA', name: 'Asma', email: 'asma@x.pk', role: 'Portal Admin', organizationId: ORG, status: 'Active' };
const manager = { id: 'U-OM', name: 'Nazar', email: 'nazar@x.pk', role: 'Operation Manager', organizationId: ORG, site: 'hascol10', status: 'Active' };
const managerB = { ...manager, id: 'U-OB', email: 'b@x.pk', organizationId: 'ORG-B', site: 'clifton' };
full.users.push(admin, manager, managerB);
const superAdmin = full.users.find((u) => u.role === 'SuperAdmin');

const viewOf = (account, organizationId = ORG) => account.role === 'Operation Manager' ? app.managerView(full, account) : app.organizationView(full, organizationId, account);
const mergeAs = (account, next, organizationId = ORG) => account.role === 'Operation Manager' ? app.mergeManager(full, next, account) : app.mergeOrganizationView(full, next, organizationId, account.role === 'SuperAdmin');
const run = (account, kind, values, row = {}, extra = {}) => app.applyForm({ kind, db: viewOf(account, extra.organizationId), full, account, organizationId: extra.organizationId || ORG, site: 'hascol10', row, values: { site: 'hascol10', ...values }, ...extra });
/** Runs a form and stores it, the way the app does. */
const commit = async (account, kind, values, row, extra) => {
  const result = await run(account, kind, values, row, extra);
  full = mergeAs(account, result.next, extra?.organizationId);
  return result.record;
};
const refuses = (promise, message) => assert.rejects(promise, (error) => { assert.match(error.message, message); return true; });
const find = (table, id) => full[table].find((r) => r.id === id);
const cash = 'SAMPLE-CASH', oil = 'SAMPLE-OIL', customer = 'SAMPLE-CUSTOMER';

// Passwords: no fixed password, and an account without one cannot sign in.
assert.equal(await app.passwordMatches('default', undefined), false);
const credential = await app.createCredential('longenough');
assert.equal(await app.passwordMatches('longenough', credential), true);
assert.equal(await app.passwordMatches('wrong-one', credential), false);
await assert.rejects(app.createCredential('short'), /8 characters/);

// Role limits from docs/ROLE_ACCESS.md, in the form and again when saving.
for (const kind of ['User', 'Site', 'Organization']) await refuses(run(admin, kind, { name: 'x' }), /cannot do this/);
for (const kind of ['User', 'Site', 'Organization', 'Price', 'Product', 'Account', 'Customer', 'Vehicle', 'Facility', 'Void', 'Reopen']) await refuses(run(manager, kind, { name: 'x' }), /cannot do this/);
await refuses(run(manager, 'Transaction', { type: 'Transfer', amount: '5', account: cash, reference: 'T-1' }), /cannot add this type/);
{
  const next = structuredClone(viewOf(admin));
  Object.assign(next.users.find((u) => u.id === 'U-OM'), { status: 'Inactive', email: 'changed@x.pk', role: 'Portal Admin', site: 'clifton', organizationId: 'ORG-B' });
  next.users.push({ ...managerB, status: 'Inactive' });
  next.users.push({ id: 'U-NEW', role: 'SuperAdmin', organizationId: ORG });
  Object.assign(next.users.find((u) => u.id === 'U-PA'), { role: 'SuperAdmin', name: 'Asma K' });
  const merged = mergeAs(admin, next);
  // Status is the only one of these an Admin can change, and only for their own managers.
  assert.deepEqual(merged.users.find((u) => u.id === 'U-OM'), { ...manager, credential: undefined, status: 'Inactive' });
  assert.equal(merged.users.find((u) => u.id === 'U-OB').status, 'Active');
  assert.ok(!merged.users.some((u) => u.id === 'U-NEW'));
  assert.equal(merged.users.find((u) => u.id === 'U-PA').role, 'Portal Admin');
  assert.equal(merged.users.find((u) => u.id === 'U-PA').name, 'Asma K');
}
{
  const next = structuredClone(viewOf(manager));
  next.transactions.forEach((t) => { t.status = 'Void'; });
  next.shifts.forEach((s) => { s.status = 'Open'; });
  next.customers[0].limit = 99999999;
  next.products[0].price = 1;
  next.users[0].role = 'SuperAdmin';
  next.meters.find((m) => m.shift === 'SAMPLE-SHIFT-CLOSED').closing = 1;
  next.tanks = next.tanks.slice(1);
  const merged = mergeAs(manager, next);
  assert.deepEqual(merged.transactions, full.transactions);
  assert.equal(merged.shifts.find((s) => s.id === 'SAMPLE-SHIFT-CLOSED').status, 'Closed');
  assert.equal(merged.customers[0].limit, 200000);
  assert.deepEqual(merged.products, full.products);
  assert.equal(merged.users.find((u) => u.id === 'U-OM').role, 'Operation Manager');
  assert.equal(merged.meters.find((m) => m.shift === 'SAMPLE-SHIFT-CLOSED').closing, 11000);
  assert.equal(merged.tanks.length, full.tanks.length);
}

// SuperAdmin account changes stick, including for the account stored as the workspace profile.
// An Admin sets a password for a manager in their organization, and nobody else.
await commit(admin, 'Reset password', { password: 'manager-pass', confirm: 'manager-pass' }, manager);
assert.ok(await app.passwordMatches('manager-pass', find('users', 'U-OM').credential));
await refuses(run(admin, 'Reset password', { password: 'manager-pass', confirm: 'other-pass' }, manager), /do not match/);
for (const target of [superAdmin, admin, managerB]) await refuses(run(admin, 'Reset password', { password: 'manager-pass', confirm: 'manager-pass' }, target), /cannot change this account/);
await refuses(run(manager, 'Reset password', { password: 'manager-pass', confirm: 'manager-pass' }, manager), /cannot do this/);
{
  full = mergeAs(admin, app.toggleStatus(viewOf(admin), 'users', 'U-OM').next);
  assert.equal(app.resolveSessionUser(full, 'U-OM'), null);
  full = mergeAs(admin, app.toggleStatus(viewOf(admin), 'users', 'U-OM').next);
  assert.equal(app.resolveSessionUser(full, 'U-OM').id, 'U-OM');
}

full.profile = { ...admin };
let saved = await commit(superAdmin, 'User', { name: 'Asma', email: 'asma@x.pk', status: 'Inactive', password: 'newpassword' }, admin);
assert.equal(app.resolveSessionUser(full, 'U-PA'), null);
assert.equal(app.resolveSessionUser(full, 'admin'), null);
assert.ok(await app.passwordMatches('newpassword', find('users', 'U-PA').credential));
await commit(superAdmin, 'User', { name: 'Asma', email: 'asma@x.pk', status: 'Active' }, find('users', 'U-PA'));
assert.ok(await app.passwordMatches('newpassword', find('users', 'U-PA').credential));
await refuses(run(superAdmin, 'User', { name: 'Copy', email: 'B@x.pk', role: 'Operation Manager', organizationId: ORG, password: 'longenough' }), /already uses this email/);
await refuses(run(superAdmin, 'User', { name: 'No password', email: 'np@x.pk', role: 'Operation Manager', organizationId: ORG }), /Enter a password/);
// A manager for an organization that is not the one open now.
saved = await commit(superAdmin, 'User', { name: 'Clifton', email: 'c@x.pk', role: 'Operation Manager', organizationId: 'ORG-B', site: 'clifton', password: 'longenough' });
assert.equal(find('users', saved.id).site, 'clifton');
await refuses(run(superAdmin, 'Site', { site: 'Clifton' }), /already exists/);
await refuses(run(admin, 'Profile', { name: 'Asma', email: superAdmin.email }), /already uses this email/);
await commit(find('users', 'U-PA'), 'Password', { current: 'newpassword', password: 'another-one', confirm: 'another-one' });
assert.ok(await app.passwordMatches('another-one', find('users', 'U-PA').credential));
await refuses(run(find('users', 'U-PA'), 'Password', { current: 'nope', password: 'another-one', confirm: 'another-one' }), /current password is not correct/);

// Meter reading: fuel received on the Receiving screen counts as available stock.
const nozzle = find('nozzles', 'SAMPLE-NOZZLE-0');
const levels = app.tankLevels(full, find('tanks', 'SAMPLE-TANK-0'));
assert.ok(levels.receipts > 4900);
const upTo = 11000 + levels.expected + 795;
await refuses(run(manager, 'Reading', { closing: String(upTo + 1), testing: '0' }, nozzle), /left in/);
await commit(manager, 'Reading', { closing: '22000', testing: '5' }, nozzle);
assert.equal(find('meters', 'SAMPLE-METER-OPEN-0').closing, 22000);
await refuses(run(manager, 'Reading', { closing: '11050', testing: '0' }, nozzle), /already sold on credit/);
await refuses(run(manager, 'Reading', { closing: '', testing: '0' }, nozzle), /valid number/);

// Price change with no reading yet keeps the old rate on fuel already pumped.
full.meters = full.meters.filter((m) => m.id !== 'SAMPLE-METER-OPEN-1');
full.transactions = full.transactions.filter((t) => t.meter !== 'SAMPLE-METER-OPEN-1');
await commit(admin, 'Price', { newprice: '280', notes: 'New rate', 'snap_SAMPLE-NOZZLE-1': '11200' }, find('products', 'SAMPLE-DIESEL'));
const diesel = full.meters.filter((m) => m.nozzle === 'SAMPLE-NOZZLE-1' && m.shift === 'SAMPLE-SHIFT-OPEN');
assert.deepEqual(diesel.map((m) => [m.opening, m.closing, m.rate, m.final]), [[11000, 11200, 275, true], [11200, 11200, 280, false]]);

// A customer picked before switching to cash is not billed.
const owed = app.outstanding(full, find('customers', customer));
saved = await commit(manager, 'Sale', { product: oil, qty: '1', method: 'Cash', account: cash, customer });
assert.equal(saved.customer, null);
assert.equal(app.outstanding(full, find('customers', customer)), owed);
assert.equal(find('products', oil).stock, 16);
await commit(admin, 'Sale', { product: oil, qty: '1', method: 'Credit', customer });
assert.equal(app.outstanding(full, find('customers', customer)), owed + 6000);
await refuses(run(manager, 'Sale', { product: oil, qty: '1.5', method: 'Cash', account: cash }), /whole number/);

// A leftover destination never adds money to a second account.
const bankBefore = app.balance(full, find('accounts', 'SAMPLE-BANK'));
await commit(admin, 'Transaction', { type: 'Expense', party: 'Tea', amount: '100', account: cash, destination: 'SAMPLE-BANK', reference: 'EXP-9' });
assert.equal(app.balance(full, find('accounts', 'SAMPLE-BANK')), bankBefore);
await refuses(run(manager, 'Transaction', { type: 'Expense', party: 'Tea', amount: '100', account: cash, reference: 'exp-9' }), /already used/);
await commit(admin, 'Transaction', { type: 'Transfer', party: 'Deposit', amount: '1000', account: cash, destination: 'SAMPLE-BANK', reference: 'TR-1' });
assert.equal(app.balance(full, find('accounts', 'SAMPLE-BANK')), bankBefore + 1000);

// Rent keeps its due date.
saved = await commit(manager, 'NFR', { facility: 'SAMPLE-FACILITY', period: '2026-12', due: '2026-12-05', amount: '15000', received: '0', account: cash });
assert.equal(saved.due, '2026-12-05');
await commit(manager, 'Rent payment', { amount: '5000', account: cash }, find('nfr', saved.id));
assert.equal(find('nfr', saved.id).received, 5000);

// Managers receive stock and set up tanks and nozzles at their own site.
const receipt = app.postReceipt(viewOf(manager), { id: 'R-1', kind: 'Receive Lubricants', site: 'hascol10', product: oil, date: day, qty: 10, party: 'Supplier', reference: 'D-1' });
full = mergeAs(manager, receipt);
assert.equal(find('products', oil).stock, 25);
assert.equal(find('products', oil).stockBySite.hascol10, 25);
assert.equal(find('receipts', 'R-1').organizationId, ORG);
saved = await commit(manager, 'Nozzle', { name: 'N9', tank: 'SAMPLE-TANK-0', opening: '50' });
assert.equal(find('nozzles', saved.id).site, 'hascol10');
await commit(manager, 'Nozzle', { name: 'N1 renamed', tank: 'SAMPLE-TANK-0', opening: '5' }, nozzle);
assert.equal(find('nozzles', nozzle.id).opening, 11000, 'a used nozzle keeps its opening meter');

// Closing, opening and reopening a shift.
const open = find('shifts', 'SAMPLE-SHIFT-OPEN');
await refuses(run(manager, 'Close shift', {}, open), /final reading/);
await commit(manager, 'Reading', { closing: '50', testing: '0' }, find('nozzles', saved.id));
await commit(manager, 'Reading', { closing: '11300', testing: '0' }, find('nozzles', 'SAMPLE-NOZZLE-1'));
await commit(manager, 'Close shift', {}, open);
await refuses(run(manager, 'Open shift', { businessDate: '2026-11-01' }), /last shift/);
await refuses(run(manager, 'Open shift', { businessDate: '2999-01-01' }), /future/);
await refuses(run(manager, 'Sale', { product: oil, qty: '1', method: 'Cash', account: cash }), /Open a shift/);
await refuses(run(admin, 'Reopen', {}, open), /reason/);
await commit(admin, 'Reopen', { notes: 'Wrong dip' }, open);
assert.equal(find('shifts', open.id).status, 'Open');
const expense = full.transactions.find((t) => t.reference === 'EXP-9');
await refuses(run(admin, 'Void', {}, expense), /reason/);
await commit(admin, 'Void', { notes: 'Typed twice' }, expense);
assert.equal(find('transactions', expense.id).status, 'Void');

// Same site name in two organizations never mixes their records.
full.transactions.push({ id: 'TX-OTHER', site: 'hascol10', organizationId: 'ORG-B', amount: 1, status: 'Posted' });
assert.ok(!viewOf(manager).transactions.some((t) => t.id === 'TX-OTHER'));

// A tank turns off only after its nozzles, takes no deliveries while off, and comes back before its nozzles do.
assert.throws(() => app.toggleStatus(viewOf(manager), 'tanks', 'SAMPLE-TANK-1'), /Turn off/);
for (const n of full.nozzles.filter((r) => r.tank === 'SAMPLE-TANK-1' && r.status === 'Active')) full = mergeAs(manager, app.toggleStatus(viewOf(manager), 'nozzles', n.id).next);
full = mergeAs(manager, app.toggleStatus(viewOf(manager), 'tanks', 'SAMPLE-TANK-1').next);
assert.equal(find('tanks', 'SAMPLE-TANK-1').status, 'Inactive');
assert.throws(() => app.postReceipt(viewOf(manager), { id: 'R-OFF', kind: 'Receive Diesel', site: 'hascol10', product: 'SAMPLE-DIESEL', tank: 'SAMPLE-TANK-1', date: day, vehicleNumber: 'V', orderRef: 'O', invoiceNumber: 'I', arrivalTime: '10:00', dipTime: '10:10', productQty: 10, requiredDip: 10, actualDip: 10, orderQty: 10 }), /matching destination tank/);
assert.throws(() => app.toggleStatus(viewOf(manager), 'nozzles', 'SAMPLE-NOZZLE-1'), /Turn on the tank/);
full = mergeAs(manager, app.toggleStatus(viewOf(manager), 'tanks', 'SAMPLE-TANK-1').next);
full = mergeAs(manager, app.toggleStatus(viewOf(manager), 'nozzles', 'SAMPLE-NOZZLE-1').next);
assert.equal(find('nozzles', 'SAMPLE-NOZZLE-1').status, 'Active');

// Facilities return to occupied, exports are safe to open in Excel, damaged data is kept.
const off = app.toggleStatus(viewOf(admin), 'facilities', 'SAMPLE-FACILITY').next;
assert.equal(app.toggleStatus(off, 'facilities', 'SAMPLE-FACILITY').next.facilities[0].status, 'Occupied');
assert.ok(app.toCsv([{ party: '=HYPERLINK("x")', amount: -5 }]).includes(`"'=HYPERLINK(""x"")","-5"`));
const store = new Map([[app.storageKey, '{broken']]);
const realError = console.error;
console.error = () => {};
app.loadWorkspace({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) });
console.error = realError;
assert.equal(store.get(app.storageKey + '-unreadable'), '{broken');

console.log('Passed role limits, passwords, forms, balances, receiving, shifts, exports and damaged data.');
