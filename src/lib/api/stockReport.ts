import { liters, pumped, revenue, type Row } from './model';
import { dashboardFigures, type DateRange } from './dashboard';
import { salesByPayment } from './operations';
import { businessDate, inReportRange } from './reportRange';

const sum = (rows: Row[], value: (r: Row) => number) => rows.reduce((total, r) => total + value(r), 0);
/** Litres have three decimals. Rounding there removes the tiny errors computers make when adding. */
const litres = (value: number) => Math.round(value * 1000) / 1000 || 0;
const byName = (a: Row, b: Row) => a.name.localeCompare(b.name, 'en', { numeric: true });
const atSite = (site: string) => (r: Row) => site === 'All Sites' || r.site === site;

export type StockRow = {
  id: string; name: string; site: string; product: string; productName: string; capacity: number;
  opening: number; received: number;
  /** Everything pumped out, testing included. */
  sold: number;
  /** The last dip, or the stock there should be when nobody has measured it yet. */
  closing: number; measured: boolean; dipMm?: number;
  /** Gain above zero, loss below it. Null until a tank is measured. */
  variance: number | null;
  /** Gain or loss for each 100 litres sold. Null when nothing was sold. */
  percent: number | null;
  meters: Row[];
};

/** Each tank over these dates, in the order the tanks were added. Opening + received - sold + gain or loss is always the closing stock. */
export function stockRows(db: Row, site: string, { from, to, shiftIds }: DateRange): StockRow[] {
  const inPeriod = (r: Row) => inReportRange(db, r, site, from, to, shiftIds);
  // Shifts arrive newest first.
  const shifts: Row[] = db.shifts.filter(inPeriod).reverse();
  const meters: Row[] = db.meters.filter(inPeriod), receipts: Row[] = db.receipts.filter((r: Row) => r.tank && inPeriod(r));
  return db.tanks.filter(atSite(site)).flatMap((tank: Row) => {
    const own = shifts.filter((s) => s.stockOpening?.[tank.id] != null);
    const readings = meters.filter((r) => r.tank === tank.id), deliveries = receipts.filter((r) => r.tank === tank.id);
    if (!own.length || (tank.status === 'Inactive' && !readings.length && !deliveries.length)) return [];
    const parts = own.map((s) => {
      const opening = Number(s.stockOpening[tank.id]), received = sum(deliveries.filter((r) => r.shift === s.id), (r) => r.qty), sold = sum(readings.filter((r) => r.shift === s.id), pumped), net = sum(readings.filter((r) => r.shift === s.id), liters);
      const expected = opening + received - sold, dip: number | undefined = s.dips?.[tank.id];
      return { expected, received, sold, net, dip, dipMm: s.dipsMm?.[tank.id] as number | undefined };
    });
    const last = parts[parts.length - 1], dipped = parts.filter((p) => p.dip != null), soldDipped = sum(dipped, (p) => p.net);
    const variance = dipped.length ? litres(sum(dipped, (p) => p.dip! - p.expected)) : null;
    return [{
      id: tank.id, name: tank.name, site: tank.site, product: tank.product, productName: db.products.find((p: Row) => p.id === tank.product)?.name || '—', capacity: tank.capacity,
      opening: Number(own[0].stockOpening[tank.id]), received: litres(sum(parts, (p) => p.received)), sold: litres(sum(parts, (p) => p.sold)),
      closing: litres(last.dip ?? last.expected), measured: last.dip != null, dipMm: last.dipMm,
      variance, percent: variance != null && soldDipped > 0 ? (variance / soldDipped) * 100 : null,
      meters: readings.map((r) => ({ ...r, name: db.nozzles.find((n: Row) => n.id === r.nozzle)?.name || 'Nozzle', net: litres(liters(r)), amount: revenue(r) })).sort(byName),
    }];
  }).sort((a: StockRow, b: StockRow) => a.site.localeCompare(b.site));
}

/** What the accounts held before these dates, what came in and went out, and what they held after. */
export function moneyFlow(db: Row, site: string, { from, to, shiftIds }: DateRange) {
  const accounts: Row[] = db.accounts.filter(atSite(site)), types = new Map<string, string>(accounts.map((a) => [a.id, a.type]));
  const began = shiftIds && db.shifts.filter((s: Row) => shiftIds.has(s.id)).map((s: Row) => String(s.start || '')).sort()[0];
  const startOf = new Map<string, string>(db.shifts.map((s: Row) => [s.id, String(s.start || '')]));
  const earlier = (r: Row) => {
    const date = businessDate(db, r);
    return r.status !== 'Void' && (!date || date < from || (!!shiftIds && date === from && !shiftIds.has(r.shift) && (startOf.get(r.shift) || '') < (began || '')));
  };
  const flow = { opening: sum(accounts, (a) => Number(a.opening) || 0), moneyIn: 0, moneyOut: 0, cash: sum(accounts.filter((a) => a.type === 'Cash'), (a) => Number(a.opening) || 0) };
  const move = (r: Row, account: string | undefined, amount: number, inside = false) => {
    if (!account || !types.has(account)) return;
    const before = earlier(r);
    if (!before && !inReportRange(db, r, 'All Sites', from, to, shiftIds)) return;
    if (types.get(account) === 'Cash') flow.cash += amount;
    if (before) flow.opening += amount;
    else if (inside) return; // Between two accounts on this report, so nothing came in or went out.
    else if (amount >= 0) flow.moneyIn += amount;
    else flow.moneyOut -= amount;
  };
  for (const t of db.transactions) {
    if (['Expense', 'Fuel Stock Receipt', 'Supplier Payment'].includes(t.type)) move(t, t.account, -t.amount);
    if (['Customer Payment', 'Fuel Collection', 'Adjustment'].includes(t.type)) move(t, t.account, t.amount);
    if (t.type === 'Transfer') {
      const inside = types.has(t.account) && types.has(t.destination);
      move(t, t.account, -t.amount, inside);
      move(t, t.destination, t.amount, inside);
    }
  }
  for (const r of db.sales) move(r, r.account, r.qty * r.rate);
  for (const r of db.rentPayments) move(r, r.account, r.amount);
  const closing = flow.opening + flow.moneyIn - flow.moneyOut;
  return { ...flow, closing, bank: closing - flow.cash };
}
export type MoneyFlow = ReturnType<typeof moneyFlow>;

/** The days with a shift at this site, newest first. */
export const reportDays = (db: Row, site: string): string[] => [...new Set<string>(db.shifts.filter((s: Row) => s.site === site).map((s: Row) => s.date))].sort().reverse();

/** Everything on one day's report for one site: the whole day, or one of its shifts. The page and the PDF both show this. */
export function dailyReport(db: Row, site: string, date: string, shiftId?: string) {
  const day: Row[] = db.shifts.filter((s: Row) => s.site === site && s.date === date).reverse();
  const shifts = day.filter((s) => !shiftId || s.id === shiftId);
  const range = { from: date, to: date, shiftIds: new Set<string>(shifts.map((s) => s.id)) };
  const { total, volume, salesLines, transactions, expenses } = dashboardFigures(db, site, range);
  const accountName = (id: string) => db.accounts.find((a: Row) => a.id === id)?.name || '—';
  const stock = stockRows(db, site, range), measured = stock.filter((t) => t.variance != null);
  return {
    site, date, day, shifts, stock, total, volume, salesLines, expenses,
    open: shifts.some((s) => s.status === 'Open'),
    managers: [...new Set(shifts.map((s) => s.manager).filter(Boolean))].join(', ') || '—',
    totals: { opening: litres(sum(stock, (t) => t.opening)), received: litres(sum(stock, (t) => t.received)), sold: litres(sum(stock, (t) => t.sold)), closing: litres(sum(stock, (t) => t.closing)), variance: measured.length ? litres(sum(measured, (t) => t.variance!)) : null },
    fuelSales: sum(stock.flatMap((t) => t.meters), (m) => m.amount),
    expenseRows: transactions.filter((t) => t.type === 'Expense').map((t) => ({ ...t, accountName: accountName(t.account) }) as Row),
    payment: salesByPayment(db, range.shiftIds),
    money: moneyFlow(db, site, range),
  };
}
export type DailyReport = ReturnType<typeof dailyReport>;
