// Cash in hand, what customers took on credit, and one customer's month.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const outfile = join(await mkdtemp(join(tmpdir(), 'ppms-cash-')), 'cash.mjs');
await build({ stdin: { contents: "export * from './src/lib/api/cash'; export * from './src/lib/api/ledger'; export * from './src/lib/api/stockReport'; export { dashboardFigures } from './src/lib/api/dashboard'; export { balance, outstanding } from './src/lib/api/model'; export { creditChoices } from './src/lib/api/operations';", resolveDir: process.cwd(), loader: 'ts' }, bundle: true, platform: 'node', format: 'esm', outfile });
const { cashInHand, cashLines, creditPurchases, customerMonth, dashboardFigures, dailyReport, moneyFlow, balance, outstanding, creditChoices } = await import(pathToFileURL(outfile));

const read = (id, shift, opening, closing, testing, rate) => ({ id, site: 'A', shift, nozzle: 'n', tank: 't', product: 'p', opening, closing, testing, rate });
const db = {
  settings: [{ site: 'A' }],
  // Newest first, as workspace() sends them.
  shifts: [{ id: 's3', site: 'A', date: '2026-12-13', status: 'Open' }, { id: 's2', site: 'A', date: '2026-12-12', status: 'Closed' }, { id: 's1', site: 'A', date: '2026-11-30', status: 'Closed' }],
  products: [{ id: 'p', name: 'Petrol', category: 'Fuel' }, { id: 'oil', name: 'Oil', category: 'Lubricant', status: 'Active', stockBySite: { A: 4 }, priceBySite: { A: 500 }, price: 500, stock: 4 }],
  nozzles: [{ id: 'n', name: 'N1', site: 'A', tank: 't', product: 'p', status: 'Active' }], tanks: [{ id: 't', site: 'A', name: 'T', product: 'p', opening: 9000, status: 'Active' }],
  customers: [{ id: 'k', name: 'Ali', site: 'A', opening: 250 }, { id: 'z', name: 'Zed', site: 'A', opening: 0 }],
  accounts: [{ id: 'till', name: 'Till', site: 'A', type: 'Cash', opening: 1000 }, { id: 'hbl', name: 'HBL', site: 'A', type: 'Bank', opening: 0 }],
  meters: [read('m3', 's3', 200, 300, 0, 50), read('m2', 's2', 100, 200, 10, 50), read('m1', 's1', 0, 100, 0, 50)],
  sales: [
    { id: 'l1', site: 'A', shift: 's2', product: 'oil', qty: 2, rate: 500, customer: 'k' }, { id: 'l2', site: 'A', shift: 's2', product: 'oil', qty: 1, rate: 500, account: 'till' },
    { id: 'l3', site: 'A', shift: 's2', product: 'oil', qty: 1, rate: 500, account: 'hbl' }, { id: 'l4', site: 'A', shift: 's2', product: 'oil', qty: 9, rate: 500, customer: 'k', status: 'Void' }],
  transactions: [
    // Typed in the open shift, for money that came in the day before.
    { id: 'c3', site: 'A', shift: 's3', type: 'Customer Payment', customer: 'k', account: 'till', amount: 300, receivedOn: '2026-12-12' },
    { id: 'c4', site: 'A', shift: 's3', type: 'Customer Payment', customer: 'k', account: 'hbl', amount: 70, receivedOn: '2026-12-13' },
    { id: 'c5', site: 'A', shift: 's3', type: 'Customer Payment', customer: 'k', account: 'till', amount: 5, receivedOn: '2026-12-05' },
    { id: 'c2', site: 'A', shift: 's2', type: 'Customer Credit Fuel Sale', customer: 'k', product: 'p', qty: 20, rate: 50, amount: 1000, meter: 'm2' },
    { id: 'c1', site: 'A', shift: 's2', type: 'Customer Credit Fuel Sale', customer: 'k', product: 'p', qty: 5, rate: 50, amount: 250, meter: 'm2' },
    { id: 'c0', site: 'A', shift: 's1', type: 'Customer Credit Fuel Sale', customer: 'k', product: 'p', qty: 2, rate: 50, amount: 100, meter: 'm1' },
    { id: 'e1', site: 'A', shift: 's2', type: 'Expense', category: 'Office', amount: 40 }, { id: 'e2', site: 'A', shift: 's2', type: 'Expense', category: 'JazzCash', amount: 60 }, { id: 'e3', site: 'A', shift: 's2', type: 'Expense', amount: 999, status: 'Void' }],
  nfr: [{ id: 'b', site: 'A', shift: 's2', amount: 800 }], rentPayments: [{ id: 'r', site: 'A', shift: 's2', bill: 'b', account: 'till', amount: 300 }], receipts: [],
};
const day = { from: '2026-12-12', to: '2026-12-12' };

// 90 L and four packs sold, 800 rent billed. Testing is not a sale.
let cash = cashInHand(db, 'A', day);
assert.deepEqual([cash.income, cash.expenses, cash.credit, cash.notInCash, cash.fromCustomers], [4500 + 2000 + 800, 100, 2250, 500 + 500, 300]);
assert.equal(cash.inHand, 7300 - 100 - 2250 - 1000 + 300);
for (const range of [day, { from: '2026-11-01', to: '2026-12-31' }, { from: '2026-12-13', to: '2026-12-13' }, { from: '2026-12-01', to: '2026-12-10' }]) {
  const figures = cashInHand(db, 'A', range), lines = cashLines(figures);
  assert.equal(lines.slice(0, -1).reduce((n, l) => n + (l.less ? -l.amount : l.amount), 0), lines.at(-1).amount, 'the lines add up');
  assert.equal(dashboardFigures(db, 'A', range).total, figures.income);
}
// One shift, a day without a shift, and the day it was typed.
assert.equal(cashInHand(db, 'A', { ...day, shiftIds: new Set(['s2']) }).fromCustomers, 300);
assert.equal(cashInHand(db, 'A', { from: '2026-12-13', to: '2026-12-13', shiftIds: new Set(['s3']) }).fromCustomers, 0, 'counted on the day it was received, and bank money is not in the drawer');
assert.equal(cashInHand(db, 'A', { from: '2026-12-01', to: '2026-12-10' }).fromCustomers, 5, 'a day without a shift');
assert.equal(cashInHand(db, 'B', day).inHand, 0);
// Rent billed before and paid now is cash that came in, not part of this sale.
const later = { ...db, rentPayments: [...db.rentPayments, { id: 'r2', site: 'A', shift: 's3', bill: 'b', account: 'till', amount: 500 }] };
assert.equal(cashInHand(later, 'A', { from: '2026-12-13', to: '2026-12-13' }).earlierRent, 500);
assert.equal(cashInHand(later, 'A', { from: '2026-12-12', to: '2026-12-13' }).notInCash, 500, 'paid in full within the dates: only the bank sale is left');

// A lubricant sale without an account: part of the sale, in the drawer when paid in cash, and in no balance.
for (const [method, inDrawer] of [['Cash', 500], ['Bank', 0]]) {
  const more = { ...db, sales: [...db.sales, { id: 'l5', site: 'A', shift: 's2', product: 'oil', qty: 1, rate: 500, method }] }, now = cashInHand(more, 'A', day);
  assert.deepEqual([now.income - cash.income, now.inHand - cash.inHand, now.credit], [500, inDrawer, cash.credit], method);
  assert.deepEqual(more.accounts.map((a) => balance(more, a)), db.accounts.map((a) => balance(db, a)));
}

// An expense never touches an account. A payment does, on its own day.
assert.equal(balance(db, db.accounts[0]), 1000 + 500 + 300 + 300 + 5);
const report = dailyReport(db, 'A', '2026-12-12', 's2');
assert.deepEqual([report.expenseRows.length, report.creditRows.length, report.cash.inHand], [2, 3, cash.inHand]);
const flow = moneyFlow(db, 'A', { ...day, shiftIds: new Set(['s2']) });
assert.equal(flow.opening, 1005); assert.equal(flow.moneyOut, 0);
assert.equal(moneyFlow(db, 'A', { from: '2026-12-13', to: '2026-12-13' }).opening, flow.closing);

assert.deepEqual(creditPurchases(db).filter((r) => r.shift === 's2' && r.status !== 'Void').map((r) => [r.customerName, r.productName, r.litres, r.packs, r.amount]), [['Ali', 'Petrol', 20, 0, 1000], ['Ali', 'Petrol', 5, 0, 250], ['Ali', 'Oil', 0, 2, 1000]]);

// The ledger: a line per day and product, the money received once, and the same total as what the customer owes.
const ledger = customerMonth(db, db.customers[0], '2026-12');
assert.deepEqual(ledger.rows.map((r) => [r.date, r.productName, r.credit, r.litres, r.packs, r.received]), [['2026-12-05', '', 0, 0, 0, 5], ['2026-12-12', 'Oil', 1000, 0, 2, 300], ['2026-12-12', 'Petrol', 1250, 25, 0, 0], ['2026-12-13', '', 0, 0, 0, 70]]);
assert.deepEqual([ledger.before, ledger.credit, ledger.received, ledger.litres, ledger.packs, ledger.after], [350, 2250, 375, 25, 2, 2225]);
assert.equal(ledger.after, outstanding(db, db.customers[0]));
assert.deepEqual([customerMonth(db, db.customers[0], '2026-11').after, customerMonth(db, db.customers[1], '2026-12').rows.length], [350, 0]);

// What can still go on credit: litres left at each price, and packs in stock.
assert.deepEqual(creditChoices(db, db.shifts[1]).map((c) => [c.id, c.rate, c.left]), [['p|50', 50, 65], ['oil', 500, 4]]);
assert.deepEqual(creditChoices(db, undefined), []);
console.log('Passed: cash in hand adds up, credit parties, dated payments, rent, expenses off the sale only, and the customer ledger.');
