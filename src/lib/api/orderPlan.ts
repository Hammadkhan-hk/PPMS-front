import type { Row } from './model';
import { stockRows } from './stockReport';

const litres = (value: number) => Math.round(value * 1000) / 1000 || 0;
const sum = (rows: PlanRow[], value: (r: PlanRow) => number) => rows.reduce((n, r) => n + value(r), 0);

export type PlanRow = {
  date: string;
  /** closed: finished. open: a shift is still running, so its figures are not final. */
  state: 'closed' | 'open';
  stock: number; received: number; total: number;
  sales: number; testing: number;
  /** All tanks of the fuel added up. Null until every one of them is measured. */
  dip: number | null;
  remaining: number;
  daysLeft: number | null;
  gain: number | null; gainPercent: number | null;
  totalGain: number | null; totalSales: number; averageSales: number | null; averageGain: number | null;
};
export type FuelPlan = { product: string; name: string; tanks: string[]; average: number | null; rows: PlanRow[]; inTanks: number; daysLeft: number | null };

/** The order planning sheet of each fuel at one site, for one month ('2026-12'). The sums are those of the Order Planning sheet, see docs/SRS.md, STOCK-03. */
export function orderPlans(db: Row, site: string, month: string): FuelPlan[] {
  const shifts: Row[] = db.shifts.filter((s: Row) => s.site === site);
  const days = [...new Set<string>(shifts.map((s) => s.date))].sort(), ofDay = (date: string) => shifts.filter((s) => s.date === date);
  const openDays = new Set(shifts.filter((s) => s.status === 'Open').map((s) => s.date));
  // The month on screen, the days its average may need, and the last day, for what is in the tanks now.
  const inThis = days.filter((date) => date.startsWith(month)), earlier = inThis.some((date) => !openDays.has(date)) ? [] : days.filter((date) => date < month && !openDays.has(date)).slice(-30);
  const used = [...new Set([...earlier, ...inThis, ...days.slice(-1)])].sort();
  const byShift = (table: string) => db[table].reduce((map: Map<string, Row[]>, r: Row) => map.has(r.shift) ? (map.get(r.shift)!.push(r), map) : map.set(r.shift, [r]), new Map<string, Row[]>());
  const meters = byShift('meters'), receipts = byShift('receipts');
  const stock = new Map(used.map((date) => {
    const own = ofDay(date), of = (map: Map<string, Row[]>) => own.flatMap((s) => map.get(s.id) || []);
    return [date, stockRows({ ...db, shifts: own, meters: of(meters), receipts: of(receipts) }, site, { from: date, to: date })];
  }));
  const fuels: Row[] = [...db.products].reverse().filter((p: Row) => p.category === 'Fuel' && db.tanks.some((t: Row) => t.site === site && t.product === p.id && (t.status !== 'Inactive' || [...stock.values()].some((rows) => rows.some((r) => r.id === t.id)))));

  return fuels.map((fuel) => {
    const line = (date: string, state: PlanRow['state'], from: Partial<PlanRow> & { stock: number }): PlanRow => {
      const { stock, received = 0, sales = 0, testing = 0, dip = null } = from;
      const total = litres(stock + received), remaining = litres(total - sales - testing);
      const gain = dip == null ? null : litres(dip - remaining);
      return { date, state, stock, received, total, sales, testing, dip, remaining, daysLeft: null, gain, gainPercent: gain != null && sales > 0 ? (gain * 100) / sales : null, totalGain: null, totalSales: 0, averageSales: null, averageGain: null };
    };
    const recorded = used.flatMap((date) => {
      const tanks = stock.get(date)!.filter((t) => t.product === fuel.id);
      if (!tanks.length) return [];
      const add = (value: (t: (typeof tanks)[number]) => number) => litres(tanks.reduce((n, t) => n + value(t), 0));
      const sales = add((t) => t.meters.reduce((n, m) => n + m.net, 0));
      return [line(date, openDays.has(date) ? 'open' : 'closed', { stock: add((t) => t.opening), received: add((t) => t.received), sales, testing: litres(add((t) => t.sold) - sales), dip: tanks.every((t) => t.measured) ? add((t) => t.closing) : null })];
    });
    // The month's average, from finished days only. A month that has none yet uses the last 30 finished days.
    const finished = recorded.filter((r) => r.state === 'closed'), inMonth = finished.filter((r) => r.date.startsWith(month));
    const basis = inMonth.length ? inMonth : finished.filter((r) => r.date < month).slice(-30);
    const average = basis.length ? sum(basis, (r) => r.sales) / basis.length : null;

    const last = recorded.at(-1);
    const start = litres(db.tanks.filter((t: Row) => t.site === site && t.product === fuel.id && t.status !== 'Inactive').reduce((n: number, t: Row) => n + t.opening, 0));

    // A day is only here once its shift was opened.
    const shown = recorded.filter((r) => r.date.startsWith(month));
    let gain = 0, sales = 0, closedSales = 0, closed = 0;
    for (const r of shown) {
      sales = litres(sales + r.sales);
      gain = litres(gain + (r.gain || 0));
      if (r.state === 'closed') { closed++; closedSales += r.sales; }
      r.totalSales = sales;
      r.averageSales = closed ? closedSales / closed : null;
      r.totalGain = r.gain == null ? null : gain;
      r.averageGain = r.gain != null && sales > 0 ? (gain * 100) / sales : null;
      r.daysLeft = average ? r.remaining / average : null;
    }
    const inTanks = last ? last.dip ?? litres(last.stock + last.received - last.sales - last.testing) : start;
    return { product: fuel.id, name: fuel.name, tanks: db.tanks.filter((t: Row) => t.site === site && t.product === fuel.id && t.status !== 'Inactive').map((t: Row) => t.name), average, rows: shown, inTanks, daysLeft: average ? inTanks / average : null };
  });
}
