// Order planning: the sums of the Order Planning sheet, tanks added together, open days, planned orders and months without sales.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const out = join(await mkdtemp(join(tmpdir(), 'ppms-order-plan-')), 'plan.mjs');
await build({ stdin: { contents: "export * from './src/lib/api/orderPlan';", resolveDir: process.cwd(), loader: 'ts' }, bundle: true, platform: 'node', format: 'esm', outfile: out, external: ['react'] });
await writeFile(out, (await readFile(out, 'utf8')).replace(/from "react"/g, `from ${JSON.stringify(import.meta.resolve('react'))}`));
const { orderPlans, firstPlanDay } = await import(pathToFileURL(out));

const tank = (id, product, more) => ({ id, name: id, site: 'A', product, capacity: 20000, opening: 0, status: 'Active', ...more });
const shift = (id, date, status, stockOpening, dips) => ({ id, site: 'A', date, start: date + 'T03:00Z', status, stockOpening, dips });
const read = (shift, tank, product, sold, testing = 0) => ({ id: shift + tank, site: 'A', shift, nozzle: 'n' + tank, tank, product, opening: 100, closing: 100 + sold + testing, testing, rate: 1 });
const db = {
  // Newest first, as the database sends them.
  products: [{ id: 'oil', name: 'Oil', category: 'Lubricant' }, { id: 'hsd', name: 'HSD', category: 'Fuel' }, { id: 'pmg', name: 'PMG', category: 'Fuel' }],
  nozzles: [], tanks: [tank('P1', 'pmg'), tank('P2', 'pmg'), tank('D1', 'hsd'), tank('B1', 'pmg', { site: 'B' })],
  shifts: [
    shift('s3', '2026-12-03', 'Open', { P1: 4000, P2: 2900, D1: 700 }, { P1: 3500 }),
    shift('s2', '2026-12-02', 'Closed', { P1: 5010, P2: 1990, D1: 800 }, { P1: 4000, P2: 2900, D1: 700 }),
    shift('s1', '2026-12-01', 'Closed', { P1: 6000, P2: 3000, D1: 900 }, { P1: 5010, P2: 1990, D1: 800 }),
  ],
  meters: [read('s1', 'P1', 'pmg', 1000), read('s1', 'P2', 'pmg', 990, 10), read('s2', 'P1', 'pmg', 1000), read('s2', 'P2', 'pmg', 1100), read('s3', 'P1', 'pmg', 500), read('s1', 'D1', 'hsd', 100), read('s2', 'D1', 'hsd', 100)],
  receipts: [{ id: 'r', site: 'A', shift: 's2', tank: 'P2', qty: 2000, date: '2026-12-02', status: 'Posted' }, { id: 'v', site: 'A', shift: 's2', tank: 'P2', qty: 9000, date: '2026-12-02', status: 'Void' }],
  fuelOrders: [{ site: 'A', product: 'pmg', date: '2026-12-01', qty: 700 }, { site: 'A', product: 'pmg', date: '2026-12-02', qty: 2500 }, { site: 'A', product: 'pmg', date: '2026-12-03', qty: 1000 }, { site: 'A', product: 'pmg', date: '2026-12-06', qty: 8000 }, { site: 'B', product: 'pmg', date: '2026-12-04', qty: 1 }],
};
const [pmg, hsd] = orderPlans(db, 'A', '2026-12', '2026-12-03');
assert.deepEqual([pmg.name, pmg.tanks, hsd.name], ['PMG', ['P1', 'P2'], 'HSD'], 'one plan per fuel, never for lubricants or another site');
const [one, two, three, four, six] = pmg.rows;
assert.deepEqual([one.stock, one.received, one.total, one.sales, one.testing, one.remaining, one.dip, one.gain], [9000, 0, 9000, 1990, 10, 7000, 7000, 0], 'both tanks together. Testing is not sold but leaves the tank. An order that never came does not count on a measured day');
assert.deepEqual([two.stock, two.order, two.received, two.total, two.remaining, two.dip, two.gain, two.totalGain], [7000, 2500, 2000, 9000, 6900, 6900, 0, 0], 'once received, the delivery counts and not the order');
assert.equal(pmg.average, 2045, 'finished days only');
assert.deepEqual([two.daysLeft, two.totalSales, two.averageSales], [6900 / 2045, 4090, 2045]);
assert.deepEqual([three.state, three.dip, three.gain, three.total, three.remaining, three.totalSales, three.averageSales], ['open', null, null, 7900, 7400, 4590, 2045], 'one tank without a dip means no dip for the fuel yet, and an order on its way counts');
assert.deepEqual([four.date, four.state, four.stock, four.remaining], ['2026-12-04', 'next', 7400, 7400]);
assert.deepEqual([six.date, six.stock, six.total, pmg.rows.length], ['2026-12-06', 7400 - 2 * 2045, 11310, 5], 'the days in between sell the average');
assert.equal(pmg.inTanks, 6400, 'what is in the tanks now, without the order');
assert.deepEqual([hsd.rows[2].sales, hsd.rows[1].gain], [0, 0]);

// A gain and a loss, in litres and for each 100 litres sold.
const loss = structuredClone(db); loss.shifts[1].dips.D1 = 690; loss.shifts[2].dips.D1 = 804; loss.shifts[1].stockOpening.D1 = 804;
assert.deepEqual(orderPlans(loss, 'A', '2026-12', '2026-12-03')[1].rows.slice(0, 2).map((r) => [r.gain, r.gainPercent, r.totalGain, r.averageGain]), [[4, 4, 4, 4], [-14, -14, -10, -5]]);

// A new month has no finished day yet, so the days before it give the average.
const month = structuredClone(db); month.shifts.shift(); month.shifts.forEach((s) => { s.date = s.date.replace('12-01', '12-30').replace('12-02', '12-31'); });
month.fuelOrders = [];
const january = orderPlans(month, 'A', '2027-01', '2027-01-01')[0];
assert.deepEqual([january.rows.length, january.rows[0].date, january.rows[0].stock, january.average], [1, '2027-01-01', 6900, 2045]);
assert.deepEqual([firstPlanDay(db, 'A', 'x'), firstPlanDay(month, 'A', 'x'), firstPlanDay(db, 'B', '2026-12-09')], ['2026-12-03', '2027-01-01', '2026-12-09']);

// A site that has not started.
const fresh = orderPlans(db, 'B', '2026-12', '2026-12-09')[0];
assert.deepEqual([fresh.rows.length, fresh.average, fresh.daysLeft], [1, null, null]);
console.log('Passed: order planning adds up tanks, uses the sheet\'s sums, and handles open days, orders, new months and new sites.');
