// The daily report's figures: tank stock, gain or loss, and money, for days with one or more shifts.
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const out = join(await mkdtemp(join(tmpdir(), 'ppms-stock-report-')), 'stock.mjs');
await build({ stdin: { contents: "export * from './src/lib/api/stockReport'; export * from './src/lib/api/dashboard';", resolveDir: process.cwd(), loader: 'ts' }, bundle: true, platform: 'node', format: 'esm', outfile: out });
const { stockRows, moneyFlow, dailyReport, reportDays, dashboardFigures } = await import(pathToFileURL(out));

const day = '2026-12-22', next = '2026-12-23';
const read = (shift, nozzle, tank, product, opening, closing, testing, rate, more) => ({ id: shift + nozzle + rate, site: 'A', shift, nozzle, tank, product, opening, closing, testing, rate, ...more });
const db = {
  products: [{ id: 'hsd', name: 'HSD', category: 'Fuel' }, { id: 'pmg', name: 'PMG', category: 'Fuel' }],
  nozzles: ['N10', 'N2', 'N7'].map((id) => ({ id, name: id, site: 'A', product: id === 'N7' ? 'hsd' : 'pmg', status: 'Active' })),
  tanks: [{ id: 'T1', name: 'Tank 1', site: 'A', product: 'pmg', capacity: 20000, status: 'Active' }, { id: 'T2', name: 'Tank 2', site: 'A', product: 'hsd', capacity: 10000, status: 'Active' },
    { id: 'T9', name: 'Old', site: 'A', product: 'hsd', capacity: 10000, status: 'Inactive' }, { id: 'TB', name: 'Other', site: 'B', product: 'pmg', capacity: 10000, status: 'Active' }],
  // Newest first, as the database sends them.
  shifts: [
    { id: 's4', site: 'A', date: next, start: '2026-12-23T02:00Z', status: 'Open', manager: 'Nazar', stockOpening: { T1: 13500, T2: 6192 }, dips: {} },
    { id: 's2', site: 'A', date: day, start: '2026-12-22T14:00Z', end: '2026-12-22T20:00Z', status: 'Closed', manager: 'Ali', stockOpening: { T1: 13153, T2: 6192, T9: 5 }, dips: { T1: 13500, T2: 6192, T9: 5 }, dipsMm: { T1: 1500 } },
    { id: 's1', site: 'A', date: day, start: '2026-12-22T02:00Z', end: '2026-12-22T14:00Z', status: 'Closed', manager: 'Nazar', stockOpening: { T1: 13791, T2: 6212, T9: 5 }, dips: { T1: 13153, T2: 6192, T9: 5 } },
    { id: 'b1', site: 'B', date: day, start: '2026-12-22T02:00Z', status: 'Closed', stockOpening: { TB: 50 }, dips: { TB: 50 } },
  ],
  meters: [read('s1', 'N10', 'T1', 'pmg', 59848, 60316, 23, 303.72), read('s1', 'N2', 'T1', 'pmg', 32314, 32537, 25, 303.72), read('s2', 'N2', 'T1', 'pmg', 32537, 32637, 0, 303.72), read('s2', 'N2', 'T1', 'pmg', 32637, 32647.1, 0, 310),
    read('s4', 'N2', 'T1', 'pmg', 32647.1, 32657.1, 0, 310)],
  receipts: [{ id: 'r', site: 'A', shift: 's2', tank: 'T1', qty: 500, date: day, status: 'Posted' }, { id: 'v', site: 'A', shift: 's2', tank: 'T1', qty: 9000, status: 'Void' }, { id: 'l', site: 'A', shift: 's2', qty: 12, status: 'Posted' }],
  accounts: [{ id: 'till', name: 'Till', site: 'A', type: 'Cash', opening: 1000 }, { id: 'hbl', name: 'HBL', site: 'A', type: 'Bank', opening: 5000 }, { id: 'other', name: 'B', site: 'B', type: 'Cash', opening: 70 }],
  transactions: [
    { id: 't0', site: 'A', shift: 's1', type: 'Fuel Collection', account: 'till', amount: 200 }, { id: 't1', site: 'A', shift: 's2', type: 'Expense', account: 'till', amount: 50, party: 'Tea' },
    { id: 't2', site: 'A', shift: 's2', type: 'Transfer', account: 'till', destination: 'hbl', amount: 300 }, { id: 't3', site: 'A', shift: 's2', type: 'Expense', account: 'till', amount: 999, status: 'Void' },
    { id: 't4', site: 'A', shift: 's4', type: 'Customer Payment', account: 'hbl', amount: 10 }, { id: 't5', site: 'A', shift: 's2', type: 'Adjustment', account: 'hbl', amount: -5 }],
  sales: [{ id: 'o', site: 'A', shift: 's2', product: 'x', qty: 2, rate: 10, account: 'till' }, { id: 'c', site: 'A', shift: 's2', product: 'x', qty: 1, rate: 10, customer: 'k' }],
  rentPayments: [{ id: 'p', site: 'A', shift: 's1', account: 'hbl', amount: 7 }], nfr: [], customers: [],
};

// One shift: testing is not a sale, but it left the tank.
const accounts = (...shifts) => moneyFlow(db, 'A', { from: day, to: day, shiftIds: new Set(shifts) });
let r = dailyReport(db, 'A', day, 's1'), [one, two] = r.stock, flow = accounts('s1');
assert.deepEqual([one.opening, one.received, one.sold, one.closing, one.variance, one.percent.toFixed(2)], [13791, 0, 691, 13153, 53, '8.24']);
assert.deepEqual([two.sold, two.variance, two.percent], [0, -20, null], 'a loss with no sales has no percentage');
assert.deepEqual(one.meters.map((m) => m.name), ['N2', 'N10'], 'nozzles in number order');
assert.deepEqual(r.stock.map((t) => t.id), ['T1', 'T2'], 'an unused tank that is turned off, and other sites, are left out');
assert.deepEqual([flow.opening, flow.moneyIn, flow.moneyOut, flow.closing], [6000, 207, 0, 6207]);

// Second shift only, then the whole day. The first shift is part of the second one's opening balance.
r = dailyReport(db, 'A', day, 's2'); flow = accounts('s2');
assert.deepEqual([r.stock[0].opening, r.stock[0].received, r.stock[0].sold, r.stock[0].variance, r.stock[0].dipMm], [13153, 500, 110.1, -42.9, 1500]);
assert.deepEqual([flow.opening, flow.moneyIn, flow.moneyOut, flow.closing, flow.cash, flow.bank], [6207, 20, 5, 6222, 920, 5302], 'a transfer between own accounts is neither in nor out, and an expense comes off the sale, not an account');
r = dailyReport(db, 'A', day);
assert.deepEqual([r.shifts.length, r.stock[0].opening, r.stock[0].closing, r.stock[0].variance, r.totals.variance, r.managers], [2, 13791, 13500, 10.1, -9.9, 'Nazar, Ali']);
assert.deepEqual([r.expenses, r.expenseRows.length, r.cash.inHand], [50, 1, r.total - 50 - 10]);
assert.ok(Math.abs(r.fuelSales - (643 * 303.72 + 100 * 303.72 + 10.1 * 310)) < 1e-6, 'recorded rates');

// An open shift shows the stock there should be, and keeps the gain or loss of the days already measured.
r = dailyReport(db, 'A', next);
assert.deepEqual([r.open, r.stock[0].closing, r.stock[0].measured, r.stock[0].variance, r.totals.variance], [true, 13490, false, null, null]);
const both = { from: day, to: next }, range = stockRows(db, 'A', both)[0];
assert.deepEqual([range.opening, range.closing, range.measured, range.variance], [13791, 13490, false, 10.1]);
for (const t of [...stockRows(db, 'All Sites', both), ...dailyReport(db, 'A', day).stock]) assert.ok(Math.abs(t.opening + t.received - t.sold + (t.variance ?? 0) - t.closing) < 1e-6, 'the line adds up: ' + t.name);

// The closing balance is the same "Cash and bank" as the dashboard card.
for (const range of [both, { from: day, to: day, shiftIds: new Set(['s1', 's2']) }, { from: next, to: next }]) for (const site of ['A', 'B', 'All Sites'])
  assert.ok(Math.abs(moneyFlow(db, site, range).closing - dashboardFigures(db, site, range).funds) < 1e-6, 'closing balance ' + site);
assert.deepEqual(reportDays(db, 'A'), [next, day]);
assert.equal(dailyReport(db, 'A', '2026-01-01').stock.length, 0);
console.log('Passed: tank stock adds up, testing out of the tank but not sold, several shifts in a day, open shifts, deliveries, voids, and balances that match the dashboard.');
