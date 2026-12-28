// Works through a few days at two stations as each role, through save() and workspace() only, and checks every rule on the way.
// Run on a freshly built local database. See docs/database/DESIGN.md.
import pg from 'pg';
import { randomUUID as uuid } from 'node:crypto';
import { mkdtemp, readFile } from 'node:fs/promises'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
pg.types.setTypeParser(1700, Number);
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(process.env.DB || '')) throw new Error('These tests write records. Set DB to a local test database, never the live one.');
const client = new pg.Client(process.env.DB); await client.connect();
const q = async (sql, v) => (await client.query(sql, v)).rows;
let pass = 0; const failed = [];
const note = (ok, name, extra) => { if (ok) pass++; else { failed.push(name); console.log('FAILED', name, '::', extra); } };
const eq = (a, b, name) => note(JSON.stringify(a) === JSON.stringify(b), name, `got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`);
async function as(who, sql, v) {
  await q('begin');
  try {
    await q("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: who, role: 'authenticated' })]);
    await q(who ? 'set local role authenticated' : 'set local role anon');
    const r = await q(sql, v); await q('commit'); return r;
  } catch (e) { await q('rollback'); throw e; }
}
const save = async (who, kind, entry) => (await as(who, 'select public.save($1,$2) as id', [kind, entry]))[0].id;
const ok = async (who, name, kind, entry) => { try { const id = await save(who, kind, entry); pass++; return id; } catch (e) { note(false, name, e.message); } };
const no = async (who, name, kind, entry, match) => { try { await save(who, kind, entry); note(false, 'refuses ' + name, 'was saved'); } catch (e) { note(match.test(e.message), 'refuses ' + name, e.message); } };
const ws = async (who, org = null) => (await as(who, 'select public.workspace($1) as w', [org]))[0].w;
const login = async (email) => (await q(`insert into auth.users(id,email,raw_app_meta_data,aud,role) values (gen_random_uuid(),$1,'{"ppms":true}','authenticated','authenticated') returning id`, [email]))[0].id;
const day = (n) => new Date(Date.now() + 5 * 36e5 + n * 864e5).toISOString().slice(0, 10);
const forbidden = /cannot do this|not found at your site|cannot add this type|permission denied/;

// People -------------------------------------------------------------------------------------------------------------
const SUPER = await login('super@x.pk');
await q("insert into profiles(id,role,full_name,email) values ($1,'super_admin','Super','super@x.pk')", [SUPER]);
const A = await ok(SUPER, 'add organization', 'Organization', { name: 'Alpha', siteName: 'North' });
const B = await ok(SUPER, 'add second organization', 'Organization', { name: 'Beta', siteName: 'North' });
await no(SUPER, 'same organization name', 'Organization', { name: 'ALPHA', siteName: 'x' }, /already exists/);
await ok(SUPER, 'add site', 'Site', { organizationId: A, site: 'South', address: 'Rd', start: '08:00' });
await no(SUPER, 'same site name', 'Site', { organizationId: A, site: 'south' }, /already exists/);
const person = async (name, role, org, site) => { const id = await login(name + '@x.pk'); await ok(SUPER, 'add ' + name, 'User', { newId: id, name, role, organizationId: org, site, phone: '1' }); return id; };
const ADMIN = await person('admin', 'Portal Admin', A), M1 = await person('m1', 'Operation Manager', A, 'North'), M2 = await person('m2', 'Operation Manager', A, 'South'), ADMINB = await person('adminb', 'Portal Admin', B);
{ const alone = await ok(SUPER, 'organization with nobody in it', 'Organization', { name: 'Empty', siteName: 'Only' }), early = { name: 'x', role: 'Operation Manager', organizationId: alone, site: 'Only' };
  await no(SUPER, 'a manager before an admin', 'User', { newId: await login('early@x.pk'), ...early }, /Add an admin first/);
  const chief = await person('chief', 'Portal Admin', alone);
  await ok(SUPER, 'that admin off', 'Status', { table: 'users', row: chief, active: false }); await no(SUPER, 'a manager while the only admin is off', 'User', { newId: await login('early2@x.pk'), ...early }, /Add an admin first/);
  await ok(SUPER, 'that admin on', 'Status', { table: 'users', row: chief, active: true }); await person('late', 'Operation Manager', alone, 'Only');
  await ok(SUPER, 'and that organization off', 'Status', { table: 'organizations', row: alone, active: false }); }
await no(SUPER, 'manager without site', 'User', { newId: uuid(), name: 'x', role: 'Operation Manager', organizationId: A }, /Choose a site/);
await no(SUPER, 'user with no sign-in', 'User', { newId: uuid(), name: 'x', role: 'Portal Admin', organizationId: A }, /was not made/);
await no(SUPER, 'another super admin', 'User', { newId: uuid(), name: 'x', role: 'SuperAdmin', organizationId: A }, /Choose a role/);
for (const [who, n] of [[ADMIN, 'admin'], [M1, 'manager']]) for (const k of ['Organization', 'Site', 'User']) await no(who, `${n} ${k}`, k, { name: 'x', siteName: 'y', site: 'z' }, forbidden);
await no(ADMIN, 'admin edits a user', 'User', { row: M1, name: 'x' }, forbidden);
await no(null, 'signed out', 'Profile', { name: 'x' }, /permission denied/);
await no(await login('nobody@x.pk'), 'sign-in with no profile', 'Profile', { name: 'x' }, forbidden);

// Nobody writes to a table directly --------------------------------------------------------------------------------------
const tables = (await q("select tablename t from pg_tables where schemaname='public'")).map((r) => r.t);
for (const t of tables) for (const who of [SUPER, ADMIN, M1]) for (const sql of [`insert into ${t} default values`, `update ${t} set created_at = now()`, `delete from ${t}`, `truncate ${t}`])
  try { await as(who, sql); note(false, 'direct ' + sql, 'allowed'); } catch (e) { note(/permission denied/.test(e.message), 'direct ' + sql, e.message); }
for (const t of [...tables, 'account_balances', 'lubricant_stock']) try { await as(null, `select * from ${t}`); note(false, 'signed out reads ' + t, 'allowed'); } catch (e) { note(/permission denied/.test(e.message), 'anon ' + t, e.message); }
for (const f of ['private.save_transaction', 'private.fuel_revenue', 'private.tank_used']) {
  const r = await q("select bool_or(has_function_privilege('authenticated', oid, 'execute')) b from pg_proc where oid::regproc::text = $1", [f]); eq(r[0].b, false, f + ' is not callable');
}

// Setup ---------------------------------------------------------------------------------------------------------------
const prod = (who, name, code, type, price, more) => ok(who, 'add ' + name, 'Product', { organizationId: A, name, code, type, price, ...more });
const PET = await prod(ADMIN, 'Petrol', 'P', 'Petrol', '260.1234'), DSL = await prod(ADMIN, 'Diesel', 'D', 'Diesel', 275), OIL = await prod(ADMIN, 'Oil', 'O', 'Lubricant', 6000.55, { site: 'North', stock: 10, stockWas: 0, pack: '4 L' });
await no(ADMIN, 'same code', 'Product', { name: 'x', code: 'p', type: 'Petrol', price: 1 }, /code already exists/);
await no(ADMIN, 'price of zero', 'Product', { name: 'x', code: 'z', type: 'Petrol', price: 0 }, /greater than zero/);
await no(ADMIN, 'five decimals in a price', 'Product', { name: 'x', code: 'z', type: 'Petrol', price: '1.12345' }, /at most 4 decimal/);
for (const k of ['Product', 'Customer', 'Account', 'Facility', 'Vehicle', 'Reopen', 'Void', 'Reset password']) await no(M1, 'manager ' + k, k, { row: PET, name: 'x' }, forbidden);
const T1 = await ok(M1, 'manager adds tank', 'Tank', { name: 'T1', product: PET, capacity: 20000, opening: 9000 });
await no(M1, 'same tank name', 'Tank', { name: 't1', product: PET, capacity: 20000, opening: 0 }, /already has a tank/);
await no(M1, 'tank of oil', 'Tank', { name: 'T9', product: OIL, capacity: 20000, opening: 0 }, /fuel product/);
await no(M1, 'stock above capacity', 'Tank', { name: 'T9', product: PET, capacity: 10, opening: 11 }, /fits in the tank/);
const T2 = await ok(M1, 'diesel tank', 'Tank', { name: 'T2', product: DSL, capacity: 20000, opening: 5000 });
const T3 = await ok(M2, 'south tank', 'Tank', { name: 'T1', product: PET, capacity: 20000, opening: 1000, site: 'North' });
eq((await ws(M2)).tanks.map((t) => t.site), ['South'], 'a manager can only add at their own site');
await no(M1, 'edit of another site tank', 'Tank', { row: T3, name: 'x', product: PET, capacity: 1, opening: 0 }, forbidden);
await no(ADMINB, 'other organization tank', 'Tank', { row: T1, name: 'x', product: PET, capacity: 1, opening: 0 }, forbidden);
await ok(M1, 'unused tank can change fuel', 'Tank', { row: T2, name: 'T2', product: DSL, capacity: 21000, opening: 5001 });
const N1 = await ok(M1, 'nozzle', 'Nozzle', { name: 'N1', tank: T1, opening: 1000 }), N2 = await ok(M1, 'nozzle 2', 'Nozzle', { name: 'N2', tank: T2, opening: 500 }), N3 = await ok(M2, 'south nozzle', 'Nozzle', { name: 'N1', tank: T3, opening: 0 });
await no(M1, 'nozzle on another site tank', 'Nozzle', { name: 'x', tank: T3, opening: 0 }, /tank at this site/);
await no(M1, 'deleting a tank in use', 'Delete tank', { row: T1 }, /nozzle or past records/);
{ const t = await ok(M1, 'spare tank', 'Tank', { name: 'Spare', product: PET, capacity: 5, opening: 0 }); await ok(M1, 'delete spare tank', 'Delete tank', { row: t }); }
await no(M1, 'tank off while nozzle on', 'Status', { table: 'tanks', row: T1, active: false }, /Turn off the nozzles/);
const CASH = await ok(ADMIN, 'cash account', 'Account', { site: 'North', name: 'Cash', type: 'Cash', opening: '1000.1234567' }), BANK = await ok(ADMIN, 'bank account', 'Account', { site: 'North', name: 'Bank', type: 'Bank', bank: 'MCB', opening: 0 }), CASHS = await ok(ADMIN, 'south cash', 'Account', { site: 'South', name: 'Cash', type: 'Cash', opening: 0 });
await no(ADMIN, 'account without a site', 'Account', { name: 'Cash', type: 'Cash', opening: 0 }, /Choose a site/);
const CUST = await ok(ADMIN, 'customer', 'Customer', { site: 'North', name: 'Truckers', limit: 100000, terms: 30, opening: 500 });
await ok(ADMIN, 'vehicle', 'Vehicle', { row: CUST, registration: 'ABC-1', type: 'Truck' });
await no(ADMIN, 'same vehicle', 'Vehicle', { row: CUST, registration: 'abc-1' }, /already registered/);
const FAC = await ok(ADMIN, 'facility', 'Facility', { site: 'North', name: 'Wash', type: 'Car Wash', tenant: 'Ali', rent: 15000, start: day(-10), end: day(100), due: 5 });
await no(ADMIN, 'agreement ending first', 'Facility', { site: 'North', name: 'W', start: day(1), end: day(0), due: 5 }, /before it starts/);

// Day one ---------------------------------------------------------------------------------------------------------------
await no(M1, 'reading with no shift', 'Reading', { row: N1, closing: 1100 }, /Open a shift/);
await no(M1, 'shift in the future', 'Open shift', { businessDate: day(1) }, /future/);
const S1 = await ok(M1, 'open shift', 'Open shift', { businessDate: day(-1) });
await no(M1, 'second open shift', 'Open shift', { businessDate: day(-1) }, /already has an open shift/);
await no(M1, 'reading below opening', 'Reading', { row: N1, closing: 999, testing: 0 }, /below the opening/);
await no(M1, 'testing above pumped', 'Reading', { row: N1, closing: 1010, testing: 11 }, /Testing litres/);
await no(M1, 'more than the tank holds', 'Reading', { row: N1, closing: 10001, testing: 0 }, /more than the 9,000 L left in T1/);
await no(M1, 'four decimals in litres', 'Reading', { row: N1, closing: '1100.1234', testing: 0 }, /at most 3 decimal/);
await no(M1, 'reading of another site', 'Reading', { row: N3, closing: 1, testing: 0 }, forbidden);
const R1 = await ok(M1, 'reading', 'Reading', { row: N1, closing: '1500.555', testing: 5 });
eq(await save(M1, 'Reading', { row: N1, closing: '1600.5', testing: 5 }), R1, 'a second reading updates the first');
await no(M1, 'collection by a manager', 'Transaction', { type: 'Fuel Collection', reference: 'x', account: CASH, amount: 1 }, forbidden);
const sale = { type: 'Customer Credit Fuel Sale', customer: CUST, meter: R1, qty: '100.5', reference: 'CR-1' };
const CR = await ok(M1, 'credit sale', 'Transaction', sale);
await no(M1, 'reference used twice', 'Transaction', { ...sale, reference: 'cr-1' }, /reference is already used/);
await no(M1, 'more litres than the reading', 'Transaction', { ...sale, reference: 'CR-2', qty: 496 }, /up to 495, the amount left/);
await no(M1, 'over the credit limit', 'Transaction', { ...sale, reference: 'CR-2', qty: 300 }, /credit limit/);
await no(M1, 'reading below litres on credit', 'Reading', { row: N1, closing: 1050, testing: 0 }, /already sold on credit/);
{ const id = uuid(), e = { type: 'Expense', reference: 'E-1', account: CASH, amount: '100.1234567', party: 'Tea', newId: id };
  await ok(M1, 'expense', 'Transaction', e); eq(await save(M1, 'Transaction', e), id, 'the same form sent twice is saved once'); eq((await q("select count(*)::int n from transactions where reference='E-1'"))[0].n, 1, 'one row'); }
eq(await q("select category, account_id, method from transactions where reference='E-1'"), [{ category: 'Other', account_id: null, method: '' }], 'an expense never names an account, and has a type');
await ok(M1, 'expense above every balance', 'Transaction', { type: 'Expense', category: 'JazzCash', reference: 'E-2', amount: 9000000, party: 'x' });
{ const list = [...(await readFile('src/lib/api/cash.ts', 'utf8')).split('expenseTypes =')[0].matchAll(/types: \[([^\]]+)\]/g)].flatMap((m) => [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]));
  eq(list.length, 32, 'the types the app offers');
  for (const [i, category] of list.entries()) await ok(M1, 'expense type ' + category, 'Transaction', { type: 'Expense', category, reference: 'ET-' + i, amount: 1, party: 'x' });
  await q("delete from transactions where reference like 'ET-%'"); }
await no(M1, 'made-up type of expense', 'Transaction', { type: 'Expense', category: 'Gift', reference: 'E-3', amount: 1 }, /type of expense/);
{ const e = (await ws(M1)).transactions.find((t) => t.reference === 'E-2'); eq([e.category, 'account' in e, 'method' in e, 'receivedOn' in e], ['JazzCash', false, false, false], 'read back with its type'); }
await no(M1, 'expense for an old shift', 'Transaction', { expenseShift: uuid(), reference: 'E-2', account: CASH, amount: 1 }, /no longer open/);
const revenue = 595.5 * 260.1234, credit = 100.5 * 260.1234;
await no(ADMIN, 'collection above fuel revenue', 'Transaction', { site: 'North', type: 'Fuel Collection', reference: 'F-1', account: CASH, amount: (revenue - credit + 0.001).toFixed(4) }, /fuel revenue/);
const FC = await ok(ADMIN, 'collection of exactly what is left', 'Transaction', { site: 'North', type: 'Fuel Collection', reference: 'F-1', account: CASH, amount: (revenue - credit).toFixed(4) });
await no(M1, 'reading below money collected', 'Reading', { row: N1, closing: 1500, testing: 0 }, /already recorded from this shift/);
await no(M1, 'payment above what is owed', 'Transaction', { type: 'Customer Payment', reference: 'P-1', account: CASH, customer: CUST, amount: 26643 }, /The customer owes Rs 26,642\.4017/);
await ok(M1, 'customer payment', 'Transaction', { type: 'Customer Payment', reference: 'P-1', account: CASH, customer: CUST, amount: 500 });
await no(ADMIN, 'transfer to the same account', 'Transaction', { site: 'North', type: 'Transfer', reference: 'TR', account: CASH, destination: CASH, amount: 5 }, /two different accounts/);
await ok(ADMIN, 'transfer', 'Transaction', { site: 'North', type: 'Transfer', reference: 'TR', account: CASH, destination: BANK, amount: 5000 });
await no(ADMIN, 'supplier payment with nothing owed', 'Transaction', { site: 'North', type: 'Supplier Payment', reference: 'SP', account: BANK, party: 'PSO', amount: 5 }, /no unpaid credit/);
// Deliveries
const del = { product: PET, tank: T1, date: day(-1), vehicleNumber: 'TL', orderRef: 'O1', invoiceNumber: 'I1', arrivalTime: '10:00', dipTime: '10:30', productQty: 5000, requiredDip: 1550, actualDip: 1546, orderQty: 5000 };
const D1 = await ok(M1, 'fuel delivery', 'Receipt', del);
await no(M1, 'delivery above capacity', 'Receipt', { ...del, productQty: 9000, actualDip: 1550 }, /capacity/);
await no(M1, 'delivery with no times', 'Receipt', { ...del, dipTime: '' }, /dip time/);
await no(M1, 'delivery into the wrong tank', 'Receipt', { ...del, tank: T2 }, /matching destination/);
await no(ADMIN, 'purchase above the balance', 'Transaction', { site: 'North', type: 'Fuel Stock Receipt', reference: 'B-1', party: 'PSO', delivery: D1, rate: 250, account: BANK, method: 'Bank' }, /only has Rs 5,000/);
await ok(ADMIN, 'bill for a delivery', 'Transaction', { site: 'North', type: 'Fuel Stock Receipt', reference: 'B-1', party: 'PSO', delivery: D1, rate: '250.5', method: 'Credit' });
await no(ADMIN, 'second bill for it', 'Transaction', { site: 'North', type: 'Fuel Stock Receipt', reference: 'B-2', party: 'PSO', delivery: D1, rate: 250, method: 'Credit' }, /no bill yet/);
const B3 = await ok(ADMIN, 'purchase with its own delivery', 'Transaction', { site: 'North', type: 'Fuel Stock Receipt', reference: 'B-3', party: 'pso', tank: T1, qty: 100, rate: 250, method: 'Credit' });
let w = await ws(ADMIN); eq(w.receipts.filter((r) => r.tank === T1).reduce((n, r) => n + r.qty, 0), 4987.097 + 100, 'a billed delivery adds stock once');
await ok(ADMIN, 'void purchase', 'Void', { row: B3, notes: 'wrong' });
w = await ws(ADMIN); eq(w.receipts.filter((r) => r.tank === T1 && r.status !== 'Void').length, 1, 'its delivery is voided with it');
await no(ADMIN, 'void twice', 'Void', { row: B3, notes: 'again' }, /already voided/);
await no(ADMIN, 'supplier paid too much', 'Transaction', { site: 'North', type: 'Supplier Payment', reference: 'SP', account: BANK, party: 'PSO', amount: 2000000 }, /You owe this supplier Rs 1,249,267\.7985/);
await ok(ADMIN, 'supplier payment', 'Transaction', { site: 'North', type: 'Supplier Payment', reference: 'SP', account: BANK, party: 'PSO', amount: 1000 });
// Lubricants
await no(M1, 'more packs than in stock', 'Sale', { product: OIL, qty: 11, account: CASH }, /Only 10 in stock/);
await no(M2, 'packs from another site', 'Sale', { product: OIL, qty: 1, account: CASHS }, /Open a shift/);
await ok(M1, 'packs received', 'Receipt', { product: OIL, qty: 5, party: 'Zic', reference: 'L1', date: day(-1) });
// It is part of the sale of the shift, so no account is needed and one that is sent is left out.
{ const sold = await ok(M1, 'lubricant sale', 'Sale', { product: OIL, qty: 1, method: 'Cash' }), old = await ok(M1, 'lubricant sale with an account', 'Sale', { product: OIL, qty: 1, account: CASH, method: 'Bank' });
  eq((await ws(M1)).sales.filter((r) => [sold, old].includes(r.id)).map((r) => [r.method, r.account ?? null, r.customer ?? null]).sort(), [['Bank', null, null], ['Cash', null, null]], 'a lubricant sale has no account');
  await no(M1, 'lubricant paid another way', 'Sale', { product: OIL, qty: 1, method: 'Barter' }, /how it was paid/); await no(M1, 'lubricant on credit to nobody', 'Sale', { product: OIL, qty: 1, method: 'Credit' }, /./); }
await ok(M1, 'lubricant on credit', 'Sale', { product: OIL, qty: 1, customer: CUST, method: 'Credit' });
await no(M1, 'half a pack', 'Sale', { product: OIL, qty: 0.5, account: CASH }, /at most 0 decimal/);
await no(M1, 'lubricant over the limit', 'Sale', { product: OIL, qty: 12, customer: CUST, method: 'Credit' }, /credit limit/);
await ok(ADMIN, 'stock correction', 'Product', { row: OIL, name: 'Oil', code: 'O', pack: '4 L', site: 'North', stock: 11, stockWas: 12, notes: 'Broken' });
eq((await ws(M1)).products.find((p) => p.id === OIL).stockBySite, { North: 11 }, 'stock after sale, delivery and correction');
await no(ADMIN, 'stock below zero', 'Product', { row: OIL, name: 'Oil', code: 'O', site: 'North', stock: 0, stockWas: 50 }, /below zero/);
// Rent
const RB = await ok(M1, 'rent bill', 'NFR', { facility: FAC, period: day(0).slice(0, 7), due: day(0), amount: 15000, received: 4000, account: CASH });
await no(M1, 'same month twice', 'NFR', { facility: FAC, period: day(0).slice(0, 7), amount: 1, received: 0, account: CASH }, /already billed/);
await no(M1, 'rent above what is owed', 'Rent payment', { row: RB, amount: 11001, account: BANK }, /up to Rs 11,000/);
await ok(M1, 'rent payment into another account', 'Rent payment', { row: RB, amount: 1000, account: BANK });
// Price change in an open shift
await no(ADMIN, 'price change without the meter', 'Price', { row: PET, newprice: 270 }, /Enter the reading for N1/);
await no(ADMIN, 'price change below the meter', 'Price', { row: PET, newprice: 270, ['snap_' + N1]: 1600 }, /cannot be below/);
await no(ADMIN, 'price change above the stock', 'Price', { row: PET, newprice: 270, ['snap_' + N1]: 90000 }, /more than the fuel left/);
await ok(ADMIN, 'price change', 'Price', { row: PET, newprice: 270, ['snap_' + N1]: 1700, notes: 'OGRA' });
w = await ws(M1); eq(w.meters.filter((m) => m.nozzle === N1).map((m) => [m.opening, m.closing, m.rate, m.final]), [[1000, 1700, 260.1234, true], [1700, 1700, 270, false]], 'readings split at the new price');
eq(w.priceHistory.map((h) => [h.site, h.old, h.price, h.reason]), [['North', 260.1234, 270, 'OGRA']], 'managers get the price history of their own site'); eq(w.users.length, 1, 'managers get only themselves'); eq(w.settings.map((s) => s.name), ['North'], 'managers get only their site');
eq((await as(M1, 'select * from audit_log')).length, 0, 'managers do not get change history');
// Closing
await no(M1, 'close with a reading missing', 'Close shift', { row: S1 }, /final reading/);
await ok(M1, 'reading at new price', 'Reading', { row: N1, closing: 1800, testing: 0 });
await ok(M1, 'diesel reading', 'Reading', { row: N2, closing: 700, testing: 10 });
await no(M1, 'close with a dip missing', 'Close shift', { row: S1 }, /dip for every tank/);
await no(M1, 'dip far off with no reason', 'DIP', { row: T1, physical: 100, dipMm: 5 }, /more than 50 L/);
await no(M1, 'dip above capacity', 'DIP', { row: T1, physical: 20001, dipMm: 5 }, /more than the tank/);
await no(M1, 'dip with no MM', 'DIP', { row: T1, physical: 13190 }, /dip in MM/); await no(M1, 'dip with an empty MM', 'DIP', { row: T1, physical: 13190, dipMm: '' }, /dip in MM|valid number/);
await no(M1, 'dip with a negative MM', 'DIP', { row: T1, physical: 13190, dipMm: -1 }, /valid number/); await no(M1, 'dip with a huge MM', 'DIP', { row: T1, physical: 13190, dipMm: 1e7 }, /smaller dip/);
await ok(M1, 'dip', 'DIP', { row: T1, physical: 13190, dipMm: 1500 }); await ok(M1, 'dip corrected', 'DIP', { row: T1, physical: 13190, dipMm: '1523.5' }); await ok(M1, 'diesel dip', 'DIP', { row: T2, physical: 4811, dipMm: 0 });
eq((await q('select tank_id, dip_mm from shift_tank_dips where shift_id = $1 and dip_mm is not null order by dip_mm desc', [S1])).map((r) => [r.tank_id, r.dip_mm]), [[T1, 1523.5], [T2, 0]], 'dip MM is stored');
{ const s = (await ws(M1)).shifts.find((x) => x.id === S1); eq([s.dipsMm[T1], s.dipsMm[T2], s.dips[T1]], [1523.5, 0, 13190], 'dip MM is read back'); }
await no(M1, 'split above litres sold', 'Sales split', { row: S1, split: { [PET]: { credit: 700, card: 100, own: 5 } } }, /more than the fuel sold for Petrol/);
await no(M2, 'split of another site', 'Sales split', { row: S1, split: {} }, forbidden);
await ok(M1, 'split', 'Sales split', { row: S1, split: { [PET]: { credit: 100, card: 50, own: 5 }, [DSL]: { credit: 0, card: 0, own: 20 } } });
{ const a = (await ws(M1)).allocations[S1]; eq([a[PET], a[DSL]], [{ card: 50, credit: 100 }, { own: 20, card: 0, credit: 0 }], 'own use follows testing unless changed'); }
// Figures match the database's own balances
w = await ws(ADMIN);
{ const bal = Object.fromEntries((await as(ADMIN, 'select account_id, balance from account_balances')).map((r) => [r.account_id, r.balance]));
  eq(bal[BANK], 5000 - 1000 + 1000, 'bank balance'); eq(+bal[CASH].toFixed(6), +(1000.1234567 + (revenue - credit) + 500 - 5000 + 4000).toFixed(6), 'cash balance'); }
await ok(M1, 'close shift', 'Close shift', { row: S1, notes: 'ok' });
await no(M1, 'reading in a closed shift', 'Reading', { row: N1, closing: 1900, testing: 0 }, /Open a shift/);
await no(ADMIN, 'void in a closed shift', 'Void', { row: CR, notes: 'x' }, /Open a shift/);
await no(M1, 'split in a closed shift', 'Sales split', { row: S1, split: {} }, /shift is closed/);
// Reopen, then day two
await no(ADMIN, 'reopen with no reason', 'Reopen', { row: S1 }, /Give a reason/);
await ok(ADMIN, 'reopen', 'Reopen', { row: S1, notes: 'fix' }); await ok(ADMIN, 'void credit sale', 'Void', { row: CR, notes: 'wrong customer' }); await ok(M1, 'close again', 'Close shift', { row: S1 });
await no(M1, 'shift before the last one', 'Open shift', { businessDate: day(-2) }, /last shift was for/);
const S2 = await ok(M1, 'next shift', 'Open shift', { businessDate: day(0) });
await no(ADMIN, 'reopen an older shift', 'Reopen', { row: S1, notes: 'x' }, /already open/);
await no(ADMIN, 'void from an older shift', 'Void', { row: FC, notes: 'x' }, /closed/);
w = await ws(M1);
eq(w.tanks.map((t) => t.opening), [13190, 4811], 'tanks open from the measured dips'); eq(w.nozzles.map((n) => n.opening), [1800, 700], 'meters carry on');
await no(M1, 'opening stock of a used tank stays', 'Reading', { row: N1, closing: 1799, testing: 0 }, /below the opening/);
await ok(M1, 'rename used tank', 'Tank', { row: T1, name: 'Main', product: DSL, capacity: 20000, opening: 1 });
w = await ws(M1); eq([w.tanks[0].name, w.tanks[0].product, w.tanks[0].opening], ['Main', PET, 13190], 'a used tank keeps its fuel and stock');
await no(M1, 'capacity below the stock', 'Tank', { row: T1, name: 'Main', product: PET, capacity: 13000, opening: 1 }, /holds more fuel/);
{ const t = await ok(M1, 'tank added in an open shift', 'Tank', { name: 'New', product: PET, capacity: 100, opening: 50 }); await ok(M1, 'and changed', 'Tank', { row: t, name: 'New', product: DSL, capacity: 100, opening: 60 });
  eq((await ws(M1)).tanks.at(-1).opening, 60, 'its opening follows'); await ok(M1, 'and deleted', 'Delete tank', { row: t }); }
// Turning things off
await no(M1, 'manager turns off a customer', 'Status', { table: 'customers', row: CUST, active: false }, forbidden);
await no(M1, 'manager turns off a user', 'Status', { table: 'users', row: M1, active: false }, forbidden);
await no(ADMIN, 'admin turns off themselves', 'Status', { table: 'users', row: ADMIN, active: false }, forbidden);
await no(ADMINB, 'admin of another organization turns off a manager', 'Status', { table: 'users', row: M1, active: false }, forbidden);
await no(ADMIN, 'admin turns off the organization', 'Status', { table: 'organizations', row: A, active: false }, forbidden);
await no(ADMIN, 'made-up table', 'Status', { table: 'audit_log', row: A, active: false }, /not found|cannot do this/);
await ok(ADMIN, 'nozzle off', 'Status', { table: 'nozzles', row: N2, active: false }); await ok(ADMIN, 'tank off', 'Status', { table: 'tanks', row: T2, active: false });
await no(ADMIN, 'nozzle on over a tank that is off', 'Status', { table: 'nozzles', row: N2, active: true }, /Turn on the tank/);
await no(M1, 'reading on a nozzle that is off', 'Reading', { row: N2, closing: 800, testing: 0 }, /Turn on this nozzle/);
await ok(ADMIN, 'manager off', 'Status', { table: 'users', row: M1, active: false });
eq(await ws(M1), null, 'a manager who is off sees nothing'); await no(M1, 'a manager who is off saves', 'Profile', { name: 'x' }, forbidden);
await ok(ADMIN, 'manager on', 'Status', { table: 'users', row: M1, active: true });
await ok(SUPER, 'organization off', 'Status', { table: 'organizations', row: B, active: false }); eq(await ws(ADMINB), null, 'an organization that is off sees nothing');
// Accounts and passwords
await ok(M1, 'own profile', 'Profile', { name: 'Manager One', phone: '2' }); await ok(M1, 'own password noted', 'Password', {});
const may = async (who, t) => (await as(who, 'select public.may_manage_user($1) m', [t]))[0].m;
eq([await may(SUPER, null), await may(ADMIN, null), await may(M1, null), await may(ADMIN, M1), await may(ADMIN, ADMIN), await may(M1, M2), await may(SUPER, ADMIN), await may(SUPER, SUPER), await may(ADMINB, M1)], [true, false, false, true, false, false, true, false, false], 'who may manage whom');
await no(ADMIN, 'admin resets the super admin', 'Reset password', { row: SUPER }, forbidden);
await no(ADMIN, 'admin resets own as someone else', 'Reset password', { row: ADMINB }, forbidden);
await q('insert into auth.sessions(id,user_id,created_at,updated_at) values (gen_random_uuid(),$1,now(),now())', [M1]); await ok(ADMIN, 'reset noted', 'Reset password', { row: M1 });
eq((await q('select count(*)::int n from auth.sessions where user_id=$1', [M1]))[0].n, 0, 'a reset signs the person out everywhere');
await ok(SUPER, 'move manager', 'User', { row: M2, name: 'M2', phone: '', site: 'North', status: 'Active' }); eq((await ws(M2)).settings[0].name, 'North', 'manager moved');
w = await ws(SUPER, A); eq([w.organizations.length, w.organizationId, w.accounts.length], [3, A, 3], 'super admin opens an organization');
eq((await ws(ADMIN, B)).organizationId, A, 'an admin cannot open another organization');
{ const h = await as(ADMIN, 'select distinct organization_id o from audit_log'); eq(h.map((r) => r.o), [A], 'an admin sees only their own history'); }
// Undoing things: a void, a repeated save or a wrong date cannot leave impossible figures behind ----------------------------
{
  const G = await ok(SUPER, 'third organization', 'Organization', { name: 'Gamma', siteName: 'West' }), BOSS = await person('boss', 'Portal Admin', G);
  const at = { site: 'West' }, fuel = await ok(BOSS, 'fuel', 'Product', { name: 'P', code: 'P', type: 'Petrol', price: 100 }), oil = await ok(BOSS, 'oil', 'Product', { ...at, name: 'O', code: 'O', type: 'Lubricant', price: 10, stock: 10, stockWas: 0 });
  const tank = await ok(BOSS, 'tank', 'Tank', { ...at, name: 'T', product: fuel, capacity: 10000, opening: 100 }), nozzle = await ok(BOSS, 'nozzle', 'Nozzle', { ...at, name: 'N', tank, opening: 0 });
  const cash = await ok(BOSS, 'cash', 'Account', { ...at, name: 'C', type: 'Cash', opening: 0 }), cash2 = await ok(BOSS, 'second cash', 'Account', { ...at, name: 'C2', type: 'Cash', opening: 0 }), buyer = await ok(BOSS, 'buyer', 'Customer', { ...at, name: 'B', limit: 100000, terms: 1, opening: 0 });
  await ok(BOSS, 'shift', 'Open shift', { ...at, businessDate: day(0) });
  const post = (name, more) => ok(BOSS, name, 'Transaction', { ...at, reference: name, account: cash, party: 'X', ...more }), undo = (row) => ['Void', { row, notes: 'mistake' }];
  const buy = await post('purchase', { type: 'Fuel Stock Receipt', tank, qty: 1000, rate: 1, method: 'Credit' });
  const reading = await ok(BOSS, 'reading', 'Reading', { row: nozzle, closing: 600, testing: 0 });
  await no(BOSS, 'void of a delivery already sold', ...undo(buy), /more fuel than T would have left/);
  const collected = await post('collection', { type: 'Fuel Collection', amount: 1000 }), spent = await post('spent', { type: 'Supplier Payment', amount: 900 });
  await no(BOSS, 'void of money already spent', ...undo(collected), /C would be left with less than zero/);
  await ok(BOSS, 'void of what was paid first', ...undo(spent));
  const moved = await post('moved', { type: 'Transfer', destination: cash2, amount: 500 }), paidOut = await post('paid out', { type: 'Supplier Payment', account: cash2, amount: 400 });
  await no(BOSS, 'void of a transfer already spent', ...undo(moved), /C2 would be left with less than zero/);
  await ok(BOSS, 'void of that payment', ...undo(paidOut)); await ok(BOSS, 'then the transfer', ...undo(moved)); await ok(BOSS, 'then the collection', ...undo(collected));
  const credit = await post('credit', { type: 'Customer Credit Fuel Sale', customer: buyer, meter: reading, qty: 10 }), paid = await post('paid', { type: 'Customer Payment', customer: buyer, amount: 1000 });
  await no(BOSS, 'void of a credit sale already paid', ...undo(credit), /B has already paid/);
  const settled = await post('settled', { type: 'Supplier Payment', party: 'X', amount: 1000 });
  await ok(BOSS, 'reading back to what was in the tank', 'Reading', { row: nozzle, closing: 100, testing: 0 });
  await no(BOSS, 'void of a purchase already paid', ...undo(buy), /X has already been paid/);
  await ok(BOSS, 'void supplier payment', ...undo(settled)); await ok(BOSS, 'void purchase', ...undo(buy)); await ok(BOSS, 'void customer payment', ...undo(paid)); await ok(BOSS, 'void credit sale', ...undo(credit));
  const correct = { ...at, row: oil, name: 'O', code: 'O', stock: 15, stockWas: 10, newId: uuid() };
  await ok(BOSS, 'stock correction', 'Product', correct); await ok(BOSS, 'the same correction sent again', 'Product', correct);
  eq((await ws(BOSS)).products.find((p) => p.id === oil).stock, 15, 'a correction sent twice counts once');
  await no(BOSS, 'fuel received in the future', 'Receipt', { ...del, ...at, product: fuel, tank, productQty: 10, date: day(1) }, /cannot be in the future/);
  await no(BOSS, 'packs received in the future', 'Receipt', { ...at, product: oil, qty: 1, party: 'X', reference: 'R', date: day(1) }, /cannot be in the future/);
  const w = await ws(BOSS); eq(w.receipts.filter((r) => r.status !== 'Void').length, 0, 'nothing half saved');
  // HOBC is a fuel of its own kind, shown in capitals.
  const hobc = await ok(BOSS, 'hobc', 'Product', { ...at, name: 'Hasron', code: 'H', type: 'HOBC', price: 385 }), hobcTank = await ok(BOSS, 'hobc tank', 'Tank', { ...at, name: 'H', product: hobc, capacity: 9000, opening: 0 });
  await ok(BOSS, 'hobc delivery', 'Receipt', { ...del, ...at, product: hobc, tank: hobcTank, date: day(0) });
  await no(BOSS, 'unknown kind of product', 'Product', { ...at, name: 'x', code: 'x', type: 'Kerosene', price: 1 }, /kind of product/);
  { const h = await ws(BOSS), p = h.products.find((x) => x.id === hobc); eq([p.category, p.fuelType, h.receipts.find((r) => r.product === hobc)?.kind, h.products.find((x) => x.id === fuel).fuelType], ['Fuel', 'HOBC', 'Receive HOBC', 'Petrol'], 'hobc in the workspace'); }
}
// Prices per site ---------------------------------------------------------------------------------------------------------
{
  const D = await ok(SUPER, 'fourth organization', 'Organization', { name: 'Delta', siteName: 'East' }); await ok(SUPER, 'its second site', 'Site', { organizationId: D, site: 'Hill' });
  const HEAD = await person('head', 'Portal Admin', D), ME = await person('me', 'Operation Manager', D, 'East'), MH = await person('mh', 'Operation Manager', D, 'Hill');
  const fuel = await ok(HEAD, 'fuel', 'Product', { name: 'P', code: 'P', type: 'Petrol', price: 100 }), oil = await ok(HEAD, 'oil', 'Product', { site: 'East', name: 'O', code: 'O', type: 'Lubricant', price: 10, stock: 10, stockWas: 0 });
  const noz = {}, cash = {};
  for (const site of ['East', 'Hill']) {
    const tank = await ok(HEAD, 'tank ' + site, 'Tank', { site, name: 'T', product: fuel, capacity: 10000, opening: 5000 }); noz[site] = await ok(HEAD, 'nozzle ' + site, 'Nozzle', { site, name: 'N', tank, opening: 0 });
    cash[site] = await ok(HEAD, 'cash ' + site, 'Account', { site, name: 'C', type: 'Cash', opening: 0 }); await ok(HEAD, 'shift ' + site, 'Open shift', { site, businessDate: day(0) });
  }
  const prices = async (who, id = fuel) => (await ws(who)).products.find((p) => p.id === id).priceBySite;
  const rates = async (site) => (await ws(HEAD)).meters.filter((m) => m.nozzle === noz[site]).map((m) => [m.opening, m.closing, m.rate]);
  await ok(MH, 'reading at Hill', 'Reading', { row: noz.Hill, closing: 40, testing: 0 });
  await no(ME, 'manager price without the meter', 'Price', { row: fuel, newprice: 110 }, /Enter the reading for N at East/);
  await no(ME, 'manager price of zero', 'Price', { row: fuel, newprice: 0 }, /greater than zero/);
  await no(ME, 'price of another organization', 'Price', { row: PET, newprice: 1 }, forbidden);
  await ok(ME, 'manager changes the price', 'Price', { row: fuel, newprice: 110, ['snap_' + noz.East]: 50, notes: 'Daily' });
  eq(await prices(HEAD), { East: 110, Hill: 100 }, 'only that site changed'); eq(await prices(ME), { East: 110 }, 'a manager gets only their own price');
  eq([await rates('East'), await rates('Hill')], [[[0, 50, 100], [50, 50, 110]], [[0, 40, 100]]], 'only that site has its readings split');
  for (const priceSite of ['Hill', 'All Sites']) await ok(ME, 'manager asks for ' + priceSite, 'Price', { row: fuel, priceSite, site: 'Hill', newprice: 111, ['snap_' + noz.East]: 60, ['snap_' + noz.Hill]: 60 });
  eq(await prices(HEAD), { East: 111, Hill: 100 }, 'and still only their own site changes'); eq((await rates('Hill')).length, 1, 'and the other readings are left alone');
  eq((await ws(MH)).priceHistory, [], 'a manager does not see the other site in the history');
  for (const t of ['site_prices', 'product_prices']) eq((await as(MH, `select 1 from ${t} where site_id is not null`)).length, 0, 'nor in ' + t);
  await ok(ME, 'manager changes an oil price', 'Price', { row: oil, newprice: 12.5 });
  const sale = await ok(ME, 'oil sale', 'Sale', { product: oil, qty: 2, method: 'Cash', account: cash.East }); eq((await ws(ME)).sales.find((x) => x.id === sale).rate, 12.5, 'sold at the price of the site');
  await no(ME, 'manager edits a product', 'Product', { row: oil, name: 'x', code: 'x' }, forbidden); await no(ME, 'manager turns off a product', 'Status', { table: 'products', row: oil, active: false }, forbidden);
  await no(HEAD, 'unknown site', 'Price', { row: fuel, priceSite: 'Moon', newprice: 5 }, /Choose a site/);
  await ok(HEAD, 'admin changes one site', 'Price', { row: fuel, priceSite: 'Hill', newprice: 105, ['snap_' + noz.Hill]: 45 }); eq(await prices(HEAD), { East: 111, Hill: 105 }, 'admin changed Hill only');
  await no(HEAD, 'all sites without every meter', 'Price', { row: fuel, priceSite: 'All Sites', newprice: 120, ['snap_' + noz.Hill]: 46 }, /Enter the reading for N at East/);
  const all = { row: fuel, priceSite: 'All Sites', newprice: 120, newId: uuid(), notes: 'All', ['snap_' + noz.East]: 70, ['snap_' + noz.Hill]: 50 };
  await ok(HEAD, 'admin changes all sites', 'Price', all); await ok(HEAD, 'the same change sent again', 'Price', all);
  const w = await ws(HEAD); eq(w.priceHistory.filter((h) => h.reason === 'All').map((h) => [h.site, h.old, h.price]).sort(), [['East', 111, 120], ['Hill', 105, 120]], 'each site keeps its own old price, once');
  eq([await prices(HEAD), w.products.find((p) => p.id === fuel).price], [{ East: 120, Hill: 120 }, 120], 'every site has the new price');
  await ok(SUPER, 'a new site', 'Site', { organizationId: D, site: 'Lake' }); eq((await prices(HEAD)).Lake, 120, 'a new site starts at the shared price');
}
// Price when a shift opens, and deleting a shift --------------------------------------------------------------------------
{
  const G = await ok(SUPER, 'fifth organization', 'Organization', { name: 'Epsilon', siteName: 'East' }); await ok(SUPER, 'second site', 'Site', { organizationId: G, site: 'Hill' });
  const HEAD = await person('ghead', 'Portal Admin', G), ME = await person('gme', 'Operation Manager', G, 'East'), OTHER = await person('gother', 'Operation Manager', G, 'Hill'), at = { site: 'East' };
  const fuel = await ok(HEAD, 'fuel', 'Product', { name: 'P', code: 'P', type: 'Petrol', price: 100 }), hsd = await ok(HEAD, 'diesel', 'Product', { name: 'D', code: 'D', type: 'Diesel', price: 200 });
  const oil = await ok(HEAD, 'oil', 'Product', { ...at, name: 'O', code: 'O', type: 'Lubricant', price: 10, stock: 5, stockWas: 0 });
  const tank = await ok(HEAD, 'tank', 'Tank', { ...at, name: 'T', product: fuel, capacity: 10000, opening: 5000 }), noz = await ok(HEAD, 'nozzle', 'Nozzle', { ...at, name: 'N', tank, opening: 10 });
  const till = await ok(HEAD, 'till', 'Account', { ...at, name: 'C', type: 'Cash', opening: 1000 }), buyer = await ok(HEAD, 'buyer', 'Customer', { ...at, name: 'B', contact: 'x', phone: '1', limit: 100000, opening: 0, terms: 30 });
  await ok(HEAD, 'truck', 'Vehicle', { row: buyer, registration: 'GX-1', type: 'Truck' }); const shop = await ok(HEAD, 'shop', 'Facility', { ...at, name: 'S', type: 'Kulfi Shop', rent: 50, start: day(0), end: day(30), due: 5 });
  const w = (who) => ws(who, G), price = async () => (await w(HEAD)).products.find((p) => p.id === fuel).priceBySite, changes = async (who) => (await w(who)).priceHistory.map((h) => [h.site, h.old, h.price, h.by]);
  const figures = async () => { const now = await as(HEAD, 'select (select sum(balance) from account_balances) cash, (select sum(owed) from customer_balances) owed, (select sum(owed) from supplier_balances) supplier, (select sum(packs) from lubricant_stock) packs'), x = await w(HEAD);
    return [now[0], x.tanks[0].opening, x.nozzles[0].opening, x.shifts.length, x.meters.length, x.transactions.length, x.receipts.length, x.sales.length, x.nfr.length, x.rentPayments.length]; };

  for (const [bad, value, why] of [['price of zero', { ['price_' + fuel]: 0 }, /greater than zero/], ['price of an oil', { ['price_' + oil]: 5 }, /Choose a product/], ['price of another organization', { ['price_' + PET]: 5 }, /Choose a product/], ['price of nothing', { price_x: 5 }, /Choose a product/]])
    await no(ME, 'opening with a ' + bad, 'Open shift', { businessDate: day(-2), ...value }, why);
  eq((await w(HEAD)).shifts.length, 0, 'a refused price opens no shift');
  const first = await ok(ME, 'open with the old price', 'Open shift', { businessDate: day(-2) }); eq(await changes(HEAD), [], 'the old price leaves no history');
  await ok(ME, 'reading', 'Reading', { row: noz, closing: 60, testing: 0 }); await ok(ME, 'dip', 'DIP', { row: tank, physical: 4940, dipMm: 5 }); await ok(ME, 'close', 'Close shift', { row: first });
  await no(OTHER, 'asking about another site', 'Ask to delete shift', { row: first }, forbidden); await no(HEAD, 'admin asking', 'Ask to delete shift', { row: first }, /can delete this shift yourself/); await no(ME, 'manager deleting', 'Delete shift', { row: first }, forbidden);
  const before = await figures();

  const second = { businessDate: day(-1), ['price_' + fuel]: 110, ['price_' + hsd]: 200, newId: uuid() };
  const shift = await ok(ME, 'open with a new price', 'Open shift', second); await ok(ME, 'the same form again', 'Open shift', second);
  eq(await price(), { East: 110, Hill: 100 }, 'only this site has the new price'); eq(await changes(ME), [['East', 100, 110, 'gme']], 'one line of history, and none for the fuel that kept its price');
  await no(HEAD, 'deleting an older shift', 'Delete shift', { row: first }, /Only the latest shift/); await no(ME, 'asking for an older shift', 'Ask to delete shift', { row: first }, /Only the latest shift/);
  const reading = await ok(ME, 'reading at the new price', 'Reading', { row: noz, closing: 160, testing: 0 }); eq((await w(ME)).meters.find((m) => m.id === reading).rate, 110, 'the whole shift sells at the new price');
  const post = (kind, e) => ok(HEAD, 'post ' + (e.type || kind), kind, { ...at, account: till, method: 'Cash', reference: e.type, ...e });
  await post('Transaction', { type: 'Fuel Collection', amount: 900, party: 'x' }); await post('Transaction', { type: 'Expense', amount: 1500, party: 'x' }); await post('Transaction', { type: 'Customer Credit Fuel Sale', customer: buyer, vehicle: (await w(HEAD)).customers[0].vehicles[0].id, meter: reading, qty: 10 }); await post('Transaction', { type: 'Customer Payment', customer: buyer, amount: 500 });
  const wrong = await post('Transaction', { type: 'Expense', amount: 7, party: 'x', reference: 'voided' }); await ok(HEAD, 'void', 'Void', { row: wrong, notes: 'typo' });
  await post('Transaction', { type: 'Fuel Stock Receipt', delivery: 'new', party: 'PSO', tank, qty: 100, rate: 90, method: 'Credit' });
  await post('Receipt', { product: oil, qty: 20, party: 'PSO', reference: 'OD', date: day(-1) }); await post('Sale', { product: oil, qty: 3 }); await post('NFR', { facility: shop, period: day(0).slice(0, 7), due: day(0), amount: 50, received: 20 });
  await ok(ME, 'dip', 'DIP', { row: tank, physical: 4900, dipMm: 5 }); await ok(ME, 'sales split', 'Sales split', { row: shift, split: { [fuel]: { credit: 10, card: 0, own: 0 } } }); await ok(ME, 'close second', 'Close shift', { row: shift });

  const asked = await ok(ME, 'manager asks, without a reason', 'Ask to delete shift', { row: shift }); await no(ME, 'asking twice', 'Ask to delete shift', { row: shift }, /already asked/);
  eq((await w(HEAD)).deleteRequests.map((r) => [r.site, r.status, r.by, r.shift]), [['East', 'Waiting', 'gme', shift]], 'the admin sees who asked'); eq((await w(OTHER)).deleteRequests, [], 'another manager does not');
  await no(ME, 'manager declining', 'Decline deletion', { row: asked }, forbidden); await no(ADMINB, 'other organization declining', 'Decline deletion', { row: asked }, forbidden); await no(ADMINB, 'other organization deleting', 'Delete shift', { row: shift }, forbidden);
  await ok(HEAD, 'decline', 'Decline deletion', { row: asked, notes: 'Looks right' }); await no(HEAD, 'declining twice', 'Decline deletion', { row: asked }, /already answered/);
  eq((await w(ME)).deleteRequests.map((r) => [r.status, r.answer, r.decidedBy]), [['Declined', 'Looks right', 'ghead']], 'the manager sees the answer'); eq((await w(HEAD)).shifts.length, 2, 'and the shift is still there');
  await ok(ME, 'manager asks again', 'Ask to delete shift', { row: shift, notes: 'Wrong meters' });

  await ok(HEAD, 'stock corrected down', 'Product', { ...at, row: oil, name: 'O', code: 'O', stock: 2, stockWas: 22 });
  await no(HEAD, 'delete that would leave less than no packs', 'Delete shift', { row: shift }, /O would have less than zero packs/); eq((await w(HEAD)).shifts.length, 2, 'nothing is half deleted');
  await ok(HEAD, 'stock back', 'Product', { ...at, row: oil, name: 'O', code: 'O', stock: 22, stockWas: 2 });
  const untouched = (await q('select count(*)::int n from transactions'))[0].n;
  await ok(HEAD, 'delete a closed shift, without a reason', 'Delete shift', { row: shift }); await no(HEAD, 'deleting twice', 'Delete shift', { row: shift }, /was deleted/);
  eq(await figures(), before, 'every balance, stock, meter and list is what it was before the shift'); eq((await q('select count(*)::int n from transactions'))[0].n, untouched, 'and nothing left the database');
  eq((await w(ME)).deleteRequests[0].status, 'Approved', 'the manager sees it was deleted'); eq((await w(ME)).shifts.map((s) => s.id), [first], 'and no longer sees the shift');
  const kept = await w(SUPER), gone = kept.shifts.find((s) => s.id === shift); eq([gone.status, gone.deletedBy, kept.transactions.filter((t) => t.shift === shift).length, kept.transactions.find((t) => t.id === wrong).status], ['Deleted', 'ghead', 6, 'Void'], 'the Super Admin still sees the shift and what was in it');
  eq((await as(HEAD, "select actor_name, action from audit_log where record_id = $1 and new_values->>'status' = 'deleted'", [shift])).length, 1, 'one line in the change history'); eq((await price()).East, 110, 'the price stays');
  for (const kind of ['Reopen', 'Sales split', 'Ask to delete shift', 'Close shift']) await no(kind.startsWith('Ask') ? ME : HEAD, kind + ' of a deleted shift', kind, { row: shift, notes: 'x', split: {} }, /deleted|closed/);

  const again = await ok(ME, 'open that day again', 'Open shift', { businessDate: day(-1) }); eq((await w(ME)).shifts[0].stockOpening[tank], 4940, 'from the dip before the deleted shift');
  await ok(ME, 'reading again', 'Reading', { row: noz, closing: 100, testing: 0 }); eq((await w(ME)).meters.at(-1).opening, 60, 'and from its meter');
  await post('Transaction', { type: 'Expense', amount: 5, party: 'x' }); await post('NFR', { facility: shop, period: day(0).slice(0, 7), due: day(0), amount: 50, received: 0 }); // The same reference and month as in the deleted shift.
  await ok(SUPER, 'delete an open shift', 'Delete shift', { row: again, notes: 'Test' }); eq(await figures(), before, 'an open shift too');
  await no(HEAD, 'the shift before a deleted one', 'Delete shift', { row: first }, /Only the latest shift/); await no(ME, 'asking for it', 'Ask to delete shift', { row: first }, /Only the latest shift/); eq((await w(HEAD)).shifts.map((s) => s.latest), [false], 'the shift before a deleted one does not become the latest');
  await ok(HEAD, 'reopen the shift before it', 'Reopen', { row: first, notes: 'x' }); await ok(HEAD, 'close it again', 'Close shift', { row: first });
  await no(ME, 'a manager skipping a day', 'Open shift', { businessDate: day(0) }, /last shift was for .* so the next one to open is/);
  const today = await ok(HEAD, 'an admin may skip a day', 'Open shift', { ...at, businessDate: day(0) }); await ok(HEAD, 'delete it', 'Delete shift', { row: today });
  // A shift left open for two days: closed late with the meter of the day it should have closed, then the missed day, then today.
  const missed = await ok(ME, 'the missed day can still be opened', 'Open shift', { businessDate: day(-1) }); eq((await w(HEAD)).shifts.map((s) => s.latest), [true, false], 'and can be deleted, though a deleted shift had a later date');
  await no(ME, 'a delivery dated another day than the shift', 'Receipt', { product: oil, qty: 1, party: 'PSO', reference: 'late', date: day(0) }, /goes into that day/); await ok(ME, 'its reading', 'Reading', { row: noz, closing: 90, testing: 0 }); 
  { const late = (kind, e) => ok(ME, 'late ' + (e.type || kind), kind, { account: till, method: 'Cash', reference: 'late', ...e }), old = await w(HEAD);
    await late('Transaction', { type: 'Expense', amount: 5, party: 'x' }); await late('Receipt', { product: fuel, tank, date: day(-1), vehicleNumber: 'TL', orderRef: 'late fuel', invoiceNumber: 'late fuel', arrivalTime: '10:00', dipTime: '10:30', productQty: 10, requiredDip: 1550, actualDip: 1546, orderQty: 10 }); await late('Receipt', { product: oil, qty: 2, party: 'PSO', reference: 'late oil', date: day(-1) }); await late('Sale', { product: oil, qty: 1 });
    const bill = await late('NFR', { facility: shop, period: day(-1).slice(0, 7), due: day(-1), amount: 50, received: 0 }); await late('Rent payment', { row: bill, amount: 20 }); await late('Price', { row: fuel, newprice: 115, ['snap_' + noz]: 90, notes: 'late price' }); await ok(ME, 'final reading at the new price', 'Reading', { row: noz, closing: 90, testing: 0 });
    const now = await w(HEAD); for (const k of ['meters', 'transactions', 'receipts', 'sales', 'nfr', 'rentPayments']) { const added = now[k].filter((r) => !old[k].some((o) => o.id === r.id)); eq([added.length > 0, added.every((r) => r.date === day(-1) && r.createdAt)], [true, true], k + ' typed today go into the day of the late shift'); }
    eq([now.priceHistory[0].reason, now.priceHistory[0].day, now.priceHistory[0].at.slice(0, 10)], ['late price', day(-1), day(0).split('-').reverse().join('/')], 'a new price shows its shift, and when it was really typed'); }
  await ok(ME, 'its dip', 'DIP', { row: tank, physical: 4910, dipMm: 5 }); await ok(ME, 'close it', 'Close shift', { row: missed }); await ok(ME, 'open today', 'Open shift', { businessDate: day(0) });
  eq((await w(HEAD)).meters.filter((m) => m.closing > m.opening).map((m) => [m.date, m.closing - m.opening]), [[day(-2), 50], [day(-1), 30]], 'each day keeps its own litres');
  { const typed = (await w(HEAD)).meters.at(-1); eq([typed.date, new Date(Date.parse(typed.createdAt) + 5 * 36e5).toISOString().slice(0, 10)], [day(-1), day(0)], 'the entry counts for the missed day, and says when it was really typed'); }
  // All readings on one sheet: all saved, or none.
  { const noz3 = await ok(HEAD, 'second nozzle', 'Nozzle', { ...at, name: 'N2', tank, opening: 500 }), now = (await w(ME)).shifts[0].id, sheet = (readings, shift = now) => ({ shift, readings }), litres = async () => (await w(ME)).meters.filter((m) => m.shift === now).map((m) => [m.nozzle === noz3 ? 'N2' : 'N', m.closing, m.testing, m.final]).sort();
    await no(ME, 'a sheet with one wrong reading', 'Readings', sheet([{ row: noz, closing: 120, testing: 0 }, { row: noz3, closing: 400, testing: 0 }]), /^N2: The closing meter cannot be below/); eq(await litres(), [], 'then none is saved');
    await no(ME, 'a sheet that empties the tank', 'Readings', sheet([{ row: noz, closing: 3090, testing: 0 }, { row: noz3, closing: 3500, testing: 0 }]), /^N2: This is more than the/); eq(await litres(), [], 'none is saved');
    await no(ME, 'an empty sheet', 'Readings', sheet([]), /at least one reading/); await no(ME, 'a sheet for a closed shift', 'Readings', sheet([{ row: noz, closing: 120, testing: 0 }], missed), /no longer open/);
    await no(OTHER, 'a sheet of another site', 'Readings', sheet([{ row: noz, closing: 120, testing: 0 }]), /Open a shift for this site first/); await no(ME, 'a nozzle that does not exist', 'Readings', sheet([{ row: uuid(), closing: 1, testing: 0 }]), forbidden);
    await ok(ME, 'both readings at once', 'Readings', sheet([{ row: noz, closing: 120, testing: 5 }, { row: noz3, closing: 540.5, testing: 0 }])); eq(await litres(), [['N', 120, 5, true], ['N2', 540.5, 0, true]], 'both are saved');
    await ok(HEAD, 'an admin corrects one', 'Readings', { ...at, ...sheet([{ row: noz, closing: 125, testing: 5 }]) }); eq(await litres(), [['N', 125, 5, true], ['N2', 540.5, 0, true]], 'and the other stays');
    { const [r] = await q('select sold_litres from tank_reconciliation where shift_id=$1 and tank_id=$2', [now, tank]), [m] = await q('select sum(closing_meter - opening_meter) as pumped, sum(testing_litres) as testing from meter_readings where shift_id=$1', [now]); eq([r.sold_litres, m.testing], [m.pumped, 5], 'testing litres leave the tank'); } }
  // Another site, whose only shift was deleted: the opening meter can be corrected.
  const tank2 = await ok(HEAD, 'tank at Hill', 'Tank', { site: 'Hill', name: 'T', product: fuel, capacity: 100, opening: 50 }), noz2 = await ok(HEAD, 'nozzle at Hill', 'Nozzle', { site: 'Hill', name: 'N', tank: tank2, opening: 1 }), only = await ok(OTHER, 'shift at Hill', 'Open shift', { businessDate: day(0) });
  await ok(OTHER, 'reading at Hill', 'Reading', { row: noz2, closing: 9, testing: 0 }); await ok(HEAD, 'delete the only shift', 'Delete shift', { row: only });
  await ok(HEAD, 'opening meter can be corrected again', 'Nozzle', { site: 'Hill', row: noz2, name: 'N', tank: tank2, opening: 25 }); eq((await w(HEAD)).nozzles.find((n) => n.id === noz2).opening, 25, 'corrected');
}
// Credit by product, payments on the day they came in, and old litre splits ------------------------------------------------
{
  const F = await ok(SUPER, 'credit organization', 'Organization', { name: 'Zeta', siteName: 'East' }), HEAD = await person('zhead', 'Portal Admin', F), ME = await person('zme', 'Operation Manager', F, 'East');
  const at = { site: 'East' }, fuel = await ok(HEAD, 'fuel', 'Product', { name: 'P', code: 'P', type: 'Petrol', price: 100 }), other = await ok(HEAD, 'other fuel', 'Product', { name: 'D', code: 'D', type: 'Diesel', price: 90 });
  const tank = await ok(HEAD, 'tank', 'Tank', { ...at, name: 'T', product: fuel, capacity: 10000, opening: 5000 }), a = await ok(HEAD, 'nozzle A', 'Nozzle', { ...at, name: 'A', tank, opening: 0 }), b = await ok(HEAD, 'nozzle B', 'Nozzle', { ...at, name: 'B', tank, opening: 0 });
  const till = await ok(HEAD, 'till', 'Account', { ...at, name: 'C', type: 'Cash', opening: 0 }), buyer = await ok(HEAD, 'buyer', 'Customer', { ...at, name: 'Ali', limit: 100000, terms: 1, opening: 0 });
  const first = await ok(ME, 'shift', 'Open shift', { businessDate: day(-1) });
  const credit = (reference, qty, more) => ({ type: 'Customer Credit Fuel Sale', customer: buyer, product: fuel, qty, reference, ...more });
  await no(ME, 'credit before any reading', 'Transaction', credit('Z0', 1), /Record a meter reading for this fuel first/);
  await ok(ME, 'reading A', 'Reading', { row: a, closing: 50, testing: 0 }); await ok(ME, 'reading B', 'Reading', { row: b, closing: 80, testing: 0 });
  await no(ME, 'more than one nozzle has left', 'Transaction', credit('Z1', 81), /litres up to 80, the most one nozzle has left/);
  await no(ME, 'credit of a fuel not sold here', 'Transaction', credit('Z1', 1, { product: other }), /Record a meter reading/);
  await no(ME, 'no litres', 'Transaction', credit('Z1', 0), /Enter litres/);
  await ok(ME, 'credit from the nozzle that has enough', 'Transaction', credit('Z1', 70)); await ok(ME, 'then from the other', 'Transaction', credit('Z2', 40));
  await no(ME, 'what is left over', 'Transaction', credit('Z3', 11), /litres up to 10,/);
  await ok(ME, 'new price', 'Price', { row: fuel, newprice: 120, ['snap_' + a]: 50, ['snap_' + b]: 80 }); await ok(ME, 'reading at the new price', 'Reading', { row: a, closing: 90, testing: 0 });
  await no(ME, 'a price nobody sold at', 'Transaction', credit('Z3', 5, { rate: 111 }), /Record a meter reading/);
  await ok(ME, 'credit at the old price', 'Transaction', credit('Z3', 5, { rate: 100 })); await ok(ME, 'credit at the new price', 'Transaction', credit('Z4', 5, { rate: 120 }));
  const sold = async (ref) => (await ws(ME)).transactions.find((t) => t.reference === ref);
  eq([(await sold('Z3')).amount, (await sold('Z4')).amount, (await sold('Z4')).product], [500, 600, fuel], 'each at its own price, with its product');
  await ok(ME, 'an old litre split', 'Sales split', { row: first, split: { [fuel]: { credit: 100, card: 60, own: 0 } } }); await ok(ME, 'a lower reading after it', 'Reading', { row: a, closing: 60, testing: 0 });
  await ok(ME, 'final reading B', 'Reading', { row: b, closing: 80, testing: 0 }); await ok(ME, 'dip', 'DIP', { row: tank, physical: 4860, dipMm: 5 }); await ok(ME, 'the split does not stop the shift from closing', 'Close shift', { row: first });
  await ok(ME, 'next shift', 'Open shift', { businessDate: day(0) });
  const paid = (reference, amount, receivedOn) => ({ type: 'Customer Payment', customer: buyer, account: till, reference, amount, receivedOn });
  await no(ME, 'a payment from tomorrow', 'Transaction', paid('P1', 10, day(1)), /cannot be in the future/);
  await no(ME, 'a payment above what is owed', 'Transaction', paid('P1', 12101, day(-1)), /owes Rs 12,100/);
  await ok(ME, 'a payment for a closed day', 'Transaction', paid('P1', 10, day(-1))); await ok(ME, 'a payment with no day', 'Transaction', paid('P2', 5));
  eq([(await sold('P1')).date, (await sold('P2')).date, (await sold('Z1')).date], [day(-1), day(0), day(-1)], 'payments show the day they came in');
}
// A nozzle set up on the wrong tank, moved during the shift ----------------------------------------------------------------
{
  const V = await ok(SUPER, 'nozzle organization', 'Organization', { name: 'Iota', siteName: 'East' }), HEAD = await person('nhead', 'Portal Admin', V), ME = await person('nme', 'Operation Manager', V, 'East'), AWAY = await person('naway', 'Portal Admin', await ok(SUPER, 'one more organization', 'Organization', { name: 'Kappa', siteName: 'East' }));
  const at = { site: 'East' }, pet = await ok(HEAD, 'petrol', 'Product', { name: 'P', code: 'P', type: 'Petrol', price: 100 }), hsd = await ok(HEAD, 'diesel', 'Product', { name: 'D', code: 'D', type: 'Diesel', price: 90.5 });
  const mk = (name, product, opening) => ok(HEAD, 'tank ' + name, 'Tank', { ...at, name, product, capacity: 10000, opening }), p1 = await mk('P1', pet, 5000), p2 = await mk('P2', pet, 3000), d1 = await mk('D1', hsd, 2000), low = await mk('LOW', hsd, 10);
  const a = await ok(HEAD, 'nozzle A', 'Nozzle', { ...at, name: 'A', tank: p1, opening: 0 }), b = await ok(HEAD, 'nozzle B', 'Nozzle', { ...at, name: 'B', tank: d1, opening: 0 });
  const till = await ok(HEAD, 'till', 'Account', { ...at, name: 'C', type: 'Cash', opening: 0 }), buyer = await ok(HEAD, 'buyer', 'Customer', { ...at, name: 'Ali', limit: 100000, terms: 1, opening: 0 });
  const move = (tank, more) => ({ ...at, row: a, name: 'A', tank, opening: 0, ...more });
  const one = async (day) => (await ws(HEAD)).meters.filter((m) => m.nozzle === a && (!day || m.shift === day)).map((m) => [m.tank, m.product, m.opening, m.closing, m.testing, m.rate]);
  const left = async (tank, shift) => Number((await q('select private.tank_expected($1, $2) n', [tank, shift]))[0].n), site = async () => { const n = (await ws(HEAD)).nozzles.find((x) => x.id === a); return [n.tank, n.product]; };
  const old = await ok(ME, 'shift', 'Open shift', { businessDate: day(-1) });
  await ok(ME, 'a manager moves it before a reading', 'Nozzle', move(p2)); await ok(ME, 'and back', 'Nozzle', move(p1));
  await ok(ME, 'reading', 'Reading', { row: a, closing: 100, testing: 10 });
  await no(ME, 'a manager moves it after a reading', 'Nozzle', move(d1), /ask an admin/); await no(AWAY, 'another organization moves it', 'Nozzle', move(d1), /not found/);
  await ok(ME, 'a manager still renames it', 'Nozzle', move(p1, { name: 'A1' }));
  await no(HEAD, 'into a tank without enough', 'Nozzle', move(low), /more than the 10 L left in LOW/); eq(await one(), [[p1, pet, 0, 100, 10, 100]], 'a refused move changes nothing');
  await ok(HEAD, 'an admin moves it to the right tank', 'Nozzle', move(d1));
  eq([await one(), await site(), await left(p1, old), await left(d1, old)], [[[d1, hsd, 0, 100, 10, 90.5]], [d1, hsd], 5000, 1900], 'the reading, fuel, rate and both tanks follow');
  await ok(SUPER, 'the super admin moves it', 'Nozzle', { ...move(p2), organizationId: V }); eq([await one(), await left(p2, old), await left(d1, old)], [[[p2, pet, 0, 100, 10, 100]], 2900, 2000], 'and again for the super admin');
  const credit = await ok(ME, 'credit', 'Transaction', { type: 'Customer Credit Fuel Sale', customer: buyer, product: pet, qty: 20, reference: 'N1' });
  await no(HEAD, 'another fuel after a credit sale', 'Nozzle', move(d1), /sold on credit/); await ok(HEAD, 'the same fuel after a credit sale', 'Nozzle', move(p1)); eq((await one())[0][5], 100, 'at the same rate');
  await ok(HEAD, 'void the credit sale', 'Void', { row: credit, notes: 'mistake' });
  const money = await ok(HEAD, 'collection', 'Transaction', { ...at, type: 'Fuel Collection', account: till, amount: 9000, reference: 'N2' });
  await no(HEAD, 'a cheaper fuel after the money came in', 'Nozzle', move(d1), /Void a collection first/); await ok(HEAD, 'void the collection', 'Void', { row: money, notes: 'mistake' });
  await ok(ME, 'split', 'Sales split', { row: old, split: { [pet]: { credit: 0, card: 50, own: 10 } } }); await no(HEAD, 'litres paid by card', 'Nozzle', move(d1), /add up to more than the fuel sold for P/);
  await ok(ME, 'split taken back', 'Sales split', { row: old, split: { [pet]: { credit: 0, card: 0, own: 0 } } });
  await ok(HEAD, 'new price of diesel', 'Price', { row: hsd, newprice: 95, priceSite: 'East', ['snap_' + b]: 5 }); await no(HEAD, 'a fuel whose price changed today', 'Nozzle', move(d1), /changed during this shift/);
  await ok(ME, 'final B', 'Reading', { row: b, closing: 5, testing: 0 }); for (const [tank, physical] of [[p1, 4900], [p2, 3000], [d1, 1995], [low, 10]]) await ok(ME, 'dip', 'DIP', { row: tank, physical, dipMm: 5 });
  await ok(ME, 'close', 'Close shift', { row: old }); const next = await ok(ME, 'next shift', 'Open shift', { businessDate: day(0) });
  await ok(ME, 'reading of today', 'Reading', { row: a, closing: 130, testing: 0 }); await ok(HEAD, 'moved today', 'Nozzle', move(d1));
  eq([await one(old), await one(next)], [[[p1, pet, 0, 100, 10, 100]], [[d1, hsd, 100, 130, 0, 95]]], 'closed days stay as they were');
}
// Planned orders -----------------------------------------------------------------------------------------------------
{
  const O = await ok(SUPER, 'orders organization', 'Organization', { name: 'Eta', siteName: 'East' }); await ok(SUPER, 'its second site', 'Site', { organizationId: O, site: 'Hill' });
  const HEAD = await person('ohead', 'Portal Admin', O), ME = await person('ome', 'Operation Manager', O, 'East'), OTHER = await person('oother', 'Operation Manager', O, 'Hill'), AWAY = await person('oaway', 'Portal Admin', await ok(SUPER, 'another organization', 'Organization', { name: 'Theta', siteName: 'East' }));
  const fuel = await ok(HEAD, 'fuel', 'Product', { name: 'P', code: 'P', type: 'Petrol', price: 100 }), other = await ok(HEAD, 'fuel without a tank', 'Product', { name: 'D', code: 'D', type: 'Diesel', price: 90 }), oil = await ok(HEAD, 'oil', 'Product', { name: 'O', code: 'O', type: 'Lubricant', price: 5, pack: '1 L', site: 'East', stock: 5, stockWas: 0 });
  const tank = await ok(HEAD, 'tank', 'Tank', { site: 'East', name: 'T', product: fuel, capacity: 10000, opening: 5000 }), noz = await ok(HEAD, 'nozzle', 'Nozzle', { site: 'East', name: 'N', tank, opening: 0 });
  const plan = (date, qty, more) => ({ product: fuel, date, qty, ...more }), orders = async (who) => (await ws(who)).fuelOrders.map((o) => [o.site, o.date, o.qty]);
  await no(ME, 'an order for yesterday before any shift', 'Fuel order', plan(day(-1), 10), /not closed yet/);
  await ok(ME, 'an order without a shift', 'Fuel order', plan(day(0), 8000)); await ok(ME, 'the same day again', 'Fuel order', plan(day(0), 16000.5)); eq(await orders(ME), [['East', day(0), 16000.5]], 'one order a day, with the last figure');
  await ok(HEAD, 'an admin plans too', 'Fuel order', plan(day(3), 5000, { site: 'East' })); await no(HEAD, 'an order without a site', 'Fuel order', plan(day(3), 5000), /Choose a site/);
  eq((await orders(OTHER)).length, 0, 'another site does not see them'); eq((await as(OTHER, 'select 1 from fuel_orders')).length, 0, 'nor in the table'); eq((await ws(AWAY)).fuelOrders, [], 'nor another organization');
  await no(OTHER, 'an order at a site without that tank', 'Fuel order', plan(day(0), 5), /has a tank for/);
  await no(AWAY, 'an order for another organization', 'Fuel order', plan(day(0), 5, { site: 'East', organizationId: O }), /has a tank for/);
  for (const [name, entry, message] of [['a fuel with no tank here', { product: other }, /has a tank for/], ['oil', { product: oil }, /has a tank for/], ['no fuel', { product: '' }, /has a tank for/], ['no day', { date: '' }, /not closed yet/], ['a wrong day', { date: 'soon' }, /valid date/], ['a day too far away', { date: day(61) }, /within the next 60 days/], ['less than nothing', { qty: -1 }, /valid number/], ['too many decimals', { qty: 1.2345 }, /at most 3 decimal/], ['nothing to take away', { date: day(5), qty: 0 }, /Enter the litres/]])
    await no(ME, 'an order with ' + name, 'Fuel order', { ...plan(day(2), 100), ...entry }, message);
  try { await as(ME, 'delete from fuel_orders'); note(false, 'orders cannot be changed around save()', 'deleted'); } catch (e) { note(/permission denied/.test(e.message), 'orders cannot be changed around save()', e.message); }
  const stock = (await ws(ME)).tanks[0].opening, shift = await ok(ME, 'open today', 'Open shift', { businessDate: day(0) }); eq([(await ws(ME)).shifts[0].stockOpening[tank], stock], [5000, 5000], 'a planned order is not stock');
  await ok(ME, 'the open day can still change', 'Fuel order', plan(day(0), 7000)); await ok(ME, 'reading', 'Reading', { row: noz, closing: 50, testing: 0 }); await ok(ME, 'dip', 'DIP', { row: tank, physical: 4950, dipMm: 5 }); await ok(ME, 'close', 'Close shift', { row: shift });
  await no(ME, 'an order for a closed day', 'Fuel order', plan(day(0), 1), /not closed yet/); await no(ME, 'taking away the order of a closed day', 'Fuel order', plan(day(0), 0), /not closed yet/);
  await ok(ME, 'zero takes an order away', 'Fuel order', plan(day(3), 0)); eq(await orders(HEAD), [['East', day(0), 7000]], 'only that one is gone');
  eq((await as(HEAD, "select action from audit_log where table_name = 'fuel_orders' order by id")).map((r) => r.action), ['insert', 'update', 'insert', 'update', 'delete'], 'every change is in the history');
}
// Sign-in guards
for (const [n, sql] of [['public sign-up', "insert into auth.users(id,email,raw_app_meta_data) values (gen_random_uuid(),'x@y.z','{\"provider\":\"email\"}')"], ['reset link', "update auth.users set recovery_token='abc' where email='super@x.pk'"]])
  try { await q(sql); note(false, n, 'allowed'); } catch (e) { note(/PPMS/.test(e.message), n, e.message); }

// The figures on screen are worked out in the browser. They must equal the database's own.
{
  const out = join(await mkdtemp(join(tmpdir(), 'ppms-figures-')), 'figures.mjs');
  await build({ stdin: { contents: "export * from './src/lib/api/model'; export * from './src/lib/api/operations';", resolveDir: process.cwd(), loader: 'ts' }, bundle: true, platform: 'node', format: 'esm', outfile: out });
  const app = await import(pathToFileURL(out));
  const db = await ws(ADMIN), same = (a, b, name) => note(Math.abs(a - b) < 1e-6, name, `${a} on screen, ${b} in the database`);
  for (const r of await as(ADMIN, 'select * from account_balances')) same(app.balance(db, db.accounts.find((a) => a.id === r.account_id)), r.balance, 'balance of ' + r.name);
  for (const r of await as(ADMIN, 'select * from customer_balances')) same(app.outstanding(db, db.customers.find((c) => c.id === r.customer_id)), r.owed, 'owed by ' + r.name);
  for (const r of await as(ADMIN, 'select * from lubricant_stock')) same(db.products.find((p) => p.id === r.product_id).stock, r.packs, 'packs');
  for (const t of db.tanks) { const l = app.tankLevels(db, t), r = l.shift && (await as(ADMIN, 'select * from tank_reconciliation where tank_id=$1 and shift_id=$2', [t.id, l.shift.id]))[0]; if (r) same(l.expected, r.expected_litres, 'expected stock of ' + t.name); }
}

console.log(`${pass} passed, ${failed.length} failed`);
await client.end(); process.exit(failed.length ? 1 : 0);
