import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(join(tmpdir(), 'ppms-sales-split-'));
const load = async (name) => { const outfile = join(dir, name + '.mjs'); await build({ entryPoints: [`src/lib/api/${name}.ts`], bundle: true, platform: 'node', format: 'esm', outfile }); return import(pathToFileURL(outfile)); };
const { dashboardFigures } = await load('dashboard');
const { fuelSales, tankLevels, salesByPayment, paymentLines } = await load('operations');

const reading = (site, shift, nozzle, product, opening, closing, testing, rate, tank) => ({ site, shift, nozzle, product, opening, closing, testing, rate, tank });
const db = {
  shifts: [{ id: 's1', site: 'A', date: '2026-12-22', status: 'Open', dips: { t1: 870 }, dipsMm: { t1: 1210.5 } }],
  // Newest first, as workspace() sends them.
  products: [{ id: 'oil', name: 'Oil', category: 'Lubricant' }, { id: 'h', name: 'HOBC', category: 'Fuel' }, { id: 'd', name: 'Diesel', category: 'Fuel' }, { id: 'p', name: 'Petrol', category: 'Fuel' }],
  nozzles: [{ id: 'n1', site: 'A', product: 'p', status: 'Active' }, { id: 'n2', site: 'A', product: 'd', status: 'Inactive' }, { id: 'n3', site: 'A', product: 'h', status: 'Active' }, { id: 'n4', site: 'B', product: 'd', status: 'Active' }],
  meters: [reading('A', 's1', 'n1', 'p', 0, 100, 10, 300, 't1'), reading('A', 's1', 'n1', 'p', 100, 150, 0, 310, 't1')],
  sales: [{ site: 'A', shift: 's1', qty: 2, rate: 1000 }], nfr: [], transactions: [], accounts: [], customers: [], rentPayments: [], receipts: [],
};
const range = { from: '2026-12-22', to: '2026-12-22' };
const lines = (data) => dashboardFigures(data, 'A', range).salesLines.map((l) => [l.name, l.amount]);
const adds = (data) => { const f = dashboardFigures(data, 'A', range); assert.equal(f.salesLines.reduce((n, l) => n + l.amount, 0), f.total); };

assert.deepEqual(lines(db), [['Petrol', 42500], ['HOBC', 0], ['Lubricants', 2000]]); adds(db);
const more = { ...db, nfr: [{ site: 'A', shift: 's1', amount: 500 }], meters: [...db.meters, reading('A', 's1', 'n2', 'd', 0, 10, 0, 315)] };
assert.deepEqual(lines(more), [['Petrol', 42500], ['Diesel', 3150], ['HOBC', 0], ['Lubricants', 2000], ['Non-fuel', 500]]); adds(more);

const split = dashboardFigures(more, 'A', range).salesLines;
assert.deepEqual(split.map((l) => l.quantity), ['140.00 L', '10.00 L', '0.00 L', '2 packs', 'Rent billed']);
assert.equal(new Set(split.map((l) => l.color)).size, 5, 'every line has its own colour');
assert.equal(split[2].color, dashboardFigures(db, 'A', range).salesLines[1].color, 'a fuel keeps its colour when others come and go');

assert.deepEqual(fuelSales(db, 'A', db.meters).map((r) => [r.name, r.litres, r.amount]), [['Petrol', 140, 42500], ['HOBC', 0, 0]]);
assert.deepEqual(fuelSales(db, 'All Sites', []).map((r) => r.name), ['Petrol', 'Diesel', 'HOBC']);

const level = tankLevels(db, { id: 't1', site: 'A', opening: 1000 });
assert.deepEqual([level.expected, level.dipMm, level.variance], [850, 1210.5, 20]);
assert.equal(tankLevels({ ...db, shifts: [{ ...db.shifts[0], dipsMm: undefined }] }, { id: 't1', site: 'A', opening: 1000 }).dipMm, undefined);
// hascol 10, 24 Dec 2026, as recorded: 30 L of diesel own use and 8.18 L of petrol by card, with no testing on the readings.
const real = { meters: [reading('A', 'c', 'n1', 'p', 0, 1317, 0, 305.71, 't1'), reading('A', 'c', 'n2', 'd', 0, 675, 0, 316.71, 't2')], allocations: { c: { p: { credit: 0, card: 8.18 }, d: { credit: 0, card: 0, own: 30 } } } };
let paid = salesByPayment(real, new Set(['c']));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
near(paid.cash.amount, 604397.3122); near(paid.card.amount, 2500.7078); near(paid.own.amount, 9501.3); near(paid.metered.amount, 616399.32);
near(paid.cash.litres, 1953.82); assert.equal(paid.unsaved, false); assert.equal(paymentLines(paid).length, 5);
// Testing on the readings, a price change in the shift, and no breakdown saved.
paid = salesByPayment(db, new Set(['s1']));
assert.equal(paid.unsaved, true);
near(paid.cash.amount + paid.card.amount + paid.credit.amount + paid.own.amount, paid.metered.amount); near(paid.metered.amount - paid.testing.amount, 42500);
near(paymentLines(paid).at(-1).amount, 42500); assert.equal(paid.own.litres, 10);
assert.equal(salesByPayment(real, new Set(['other'])).metered.litres, 0);
console.log('Passed: sales lines add up to the total, fuels per site, recorded rates, lubricants kept out of the fuel table, dip in MM.');
