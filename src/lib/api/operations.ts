import { addDays, today } from '../utils';
import { liters, money, pumped, revenue, type Row } from './model';

export const fuelKind = (product: Row) => 'Receive ' + (product.category === 'Lubricant' ? 'Lubricants' : product.fuelType);

export function shiftOrder(a: Row, b: Row) {
  return b.date.localeCompare(a.date) || String(b.start || '').localeCompare(String(a.start || ''));
}

/** A shift lasts 24 hours from the site's opening time on its day. */
export const shiftDue = (db: Row, shift: Row) => new Date(`${addDays(shift.date, 1)}T${db.settings.find((s: Row) => s.site === shift.site)?.start || '07:00'}:00+05:00`);
/** Two hours are allowed for the last readings. */
export const closedLate = (db: Row, shift: Row) => (shift.end ? new Date(shift.end).getTime() : Date.now()) > shiftDue(db, shift).getTime() + 2 * 36e5;

/** The day the next shift is for: the one after the last shift, so no day is missed, but never after today. Undefined for a site's first shift. */
export function nextShiftDate(db: Row, site: string): string | undefined {
  const last = db.shifts.filter((s: Row) => s.site === site).reduce((latest: string, s: Row) => (s.date > latest ? s.date : latest), '');
  if (!last) return undefined;
  const next = addDays(last, 1);
  return next > today() ? today() : next;
}

const shiftTables = ['meters', 'transactions', 'receipts', 'sales', 'nfr', 'rentPayments'];
/** Moves deleted shifts and their entries to `deleted`, so no screen can count them. Only the Super Admin is sent any. */
export function splitDeleted(db: Row): Row {
  const gone = new Set(db.shifts.filter((s: Row) => s.status === 'Deleted').map((s: Row) => s.id));
  const next: Row = { ...db, shifts: db.shifts.filter((s: Row) => !gone.has(s.id)), deleted: { shifts: db.shifts.filter((s: Row) => gone.has(s.id)) } };
  for (const table of shiftTables) {
    next[table] = db[table].filter((r: Row) => !gone.has(r.shift));
    next.deleted[table] = db[table].filter((r: Row) => gone.has(r.shift));
  }
  return next;
}

/** What a shift holds, for the question before it is deleted. Kinds with nothing in them are left out. */
export function shiftContents(db: Row, shift: Row): [string, string][] {
  const own = (table: string): Row[] => db[table].filter((r: Row) => r.shift === shift.id && r.status !== 'Void');
  const add = (rows: Row[], value: (r: Row) => number) => rows.reduce((n, r) => n + value(r), 0);
  const meters = own('meters'), sales = own('sales'), transactions = own('transactions'), deliveries = own('receipts'), rent = own('nfr'), payments = own('rentPayments'), dips = Object.keys(shift.dips || {}).length;
  const groups: [string, number, string][] = [
    ['Fuel sales', meters.length, money(add(meters, revenue))], ['Tank dips', dips, String(dips)], ['Lubricant sales', sales.length, money(add(sales, (r) => r.qty * r.rate))],
    ['Transactions', transactions.length, String(transactions.length)], ['Deliveries', deliveries.length, String(deliveries.length)],
    ['Rent billed', rent.length, money(add(rent, (r) => r.amount))], ['Rent received', payments.length, money(add(payments, (r) => r.amount))],
  ];
  return groups.filter(([, count]) => count > 0).map(([label, , text]) => [label, text]);
}

export function lastOperatingDay(shifts: Row[], site: string) {
  const closed = shifts.filter((s) => s.status === 'Closed' && (site === 'All Sites' || s.site === site));
  const date = closed.reduce((latest, s) => (s.date > latest ? s.date : latest), '');
  return { date, ids: new Set(closed.filter((s) => s.date === date).map((s) => s.id)) };
}

/** Packs of a lubricant at one site. */
export const siteStock = (product: Row, site: string): number => product.stockBySite?.[site] ?? 0;

/** A product's price at one site. */
export const priceAt = (product: Row, site: string): number => product.priceBySite?.[site] ?? product.price;
/** The price at the chosen site. For all sites: one price when they agree, otherwise each site's own. */
export function priceText(product: Row, site = 'All Sites'): string {
  const prices: [string, number][] = Object.entries(product.priceBySite || {});
  if (site !== 'All Sites' || new Set(prices.map(([, price]) => price)).size < 2) return money(site === 'All Sites' ? prices[0]?.[1] ?? product.price : priceAt(product, site));
  return prices.map(([name, price]) => `${name}: ${money(price)}`).join(' · ');
}

/** Fuel deliveries still waiting for their bill. */
export const unbilledDeliveries = (db: Row, site: string): Row[] =>
  db.receipts.filter((r: Row) => r.site === site && r.tank && !r.billed && r.status !== 'Void' && r.qty > 0);

/** Opening stock, receipts, sales and the measured dip for the tank's open (or latest) shift. */
export function tankLevels(db: Row, tank: Row) {
  const shift = db.shifts.find((s: Row) => s.site === tank.site && s.status === 'Open') || db.shifts.find((s: Row) => s.site === tank.site);
  const inShift = (rows: Row[]) => rows.filter((r) => r.tank === tank.id && r.shift === shift?.id && r.status !== 'Void');
  const sold = inShift(db.meters).reduce((n, r) => n + pumped(r), 0);
  const receipts = inShift(db.receipts).reduce((n, r) => n + r.qty, 0);
  const expected = tank.opening + receipts - sold;
  const physical: number | undefined = shift?.dips?.[tank.id];
  const dipMm: number | undefined = shift?.dipsMm?.[tank.id];
  return { shift, sold, receipts, expected, physical, dipMm, variance: physical == null ? null : physical - expected };
}

/** Net litres and sales of each fuel in these readings. A fuel sold at the site but not in the readings shows zero. */
export function fuelSales(db: Row, site: string, readings: Row[]) {
  const onSale = new Set(db.nozzles.filter((n: Row) => n.status === 'Active' && (site === 'All Sites' || n.site === site)).map((n: Row) => n.product));
  return [...db.products].reverse().filter((p: Row) => p.category === 'Fuel' && (onSale.has(p.id) || readings.some((r) => r.product === p.id))).map((p: Row) => {
    const own = readings.filter((r) => r.product === p.id);
    return { id: p.id as string, name: p.name as string, litres: own.reduce((n, r) => n + liters(r), 0), amount: own.reduce((n, r) => n + revenue(r), 0) };
  });
}

/** What still has to be recorded before a shift can close. */
export function closingChecklist(db: Row, shift: Row) {
  const inUse = (r: Row) => r.site === shift.site && r.status !== 'Inactive';
  return {
    nozzles: db.nozzles.filter(inUse).map((n: Row) => ({ id: n.id, name: n.name, done: !!db.meters.filter((r: Row) => r.nozzle === n.id && r.shift === shift.id).at(-1)?.final })) as { id: string; name: string; done: boolean }[],
    tanks: db.tanks.filter(inUse).map((t: Row) => ({ id: t.id, name: t.name, done: shift.dips?.[t.id] != null })) as { id: string; name: string; done: boolean }[],
  };
}

/** True once a tank or nozzle has records behind it, so its site, fuel and opening figure can no longer change. */
export function hasHistory(db: Row, id?: string) {
  if (!id) return false;
  return [db.nozzles, db.meters, db.receipts].some((rows: Row[]) => rows.some((r) => r.nozzle === id || r.tank === id))
    || db.shifts.some((s: Row) => Object.hasOwn(s.dips, id));
}

/** The same sum the database does when a delivery is saved. */
export function fuelReceiptAmounts(productQty: number, requiredDip: number, actualDip: number, orderQty: number) {
  if (![productQty, requiredDip, actualDip, orderQty].every(Number.isFinite) || productQty <= 0 || requiredDip <= 0 || actualDip < 0 || orderQty <= 0) return null;
  const qty = Math.round(((productQty * actualDip) / requiredDip) * 1000) / 1000;
  return { dipDifference: actualDip - requiredDip, qty, shortageExcess: qty - orderQty };
}

/**
 * How the fuel of these shifts was paid for, from each shift's saved sales breakdown. The four lines always add up to
 * `metered`, and `metered` less `testing` is always the fuel sales shown everywhere else.
 */
export function salesByPayment(db: Row, shiftIds: Set<string>) {
  const lines = { cash: { litres: 0, amount: 0 }, card: { litres: 0, amount: 0 }, credit: { litres: 0, amount: 0 }, own: { litres: 0, amount: 0 } };
  const metered = { litres: 0, amount: 0 }, testing = { litres: 0, amount: 0 };
  const groups = new Map<string, Row[]>();
  for (const r of db.meters.filter((m: Row) => shiftIds.has(m.shift) && m.status !== 'Void')) {
    const key = r.shift + '|' + r.product;
    groups.set(key, [...(groups.get(key) || []), r]);
  }
  for (const rows of groups.values()) {
    const add = (value: (r: Row) => number) => rows.reduce((n, r) => n + value(r), 0);
    const total = add((r) => r.closing - r.opening), amount = add((r) => (r.closing - r.opening) * r.rate), tested = add((r) => Number(r.testing || 0));
    // After a price change in the shift, every line uses the average rate, as Cash and Credit Sales does.
    const rate = total ? amount / total : 0, saved = { credit: 0, card: 0, own: tested, ...db.allocations?.[rows[0].shift]?.[rows[0].product] };
    const credit = Number(saved.credit), card = Number(saved.card), own = Number(saved.own);
    for (const [name, litres] of Object.entries({ cash: allocation(total, credit, card, own).cash, card, credit, own })) {
      lines[name as keyof typeof lines].litres += litres;
      lines[name as keyof typeof lines].amount += litres * rate;
    }
    metered.litres += total;
    metered.amount += amount;
    testing.litres += tested;
    testing.amount += add((r) => Number(r.testing || 0) * r.rate);
  }
  const withFuel = new Set([...groups.keys()].map((key) => key.split('|')[0]));
  return { ...lines, metered, testing, /** Some shift here has fuel but nobody saved its breakdown, so all of that fuel counts as cash. */ unsaved: [...withFuel].some((id) => !db.allocations?.[id]) };
}
export type SalesByPayment = ReturnType<typeof salesByPayment>;

/** The lines a report shows, in order. The screen and the PDF both use this. */
export function paymentLines(sales: SalesByPayment): { label: string; litres: number; amount: number; sum?: boolean }[] {
  return [
    { label: 'Cash sales', ...sales.cash }, { label: 'QR and card', ...sales.card }, { label: 'Credit sales', ...sales.credit }, { label: 'Own use and testing', ...sales.own },
    { label: 'Fuel through the meters', ...sales.metered, sum: true },
    ...(sales.testing.litres ? [{ label: 'Less: testing on the readings', litres: -sales.testing.litres, amount: -sales.testing.amount }, { label: 'Fuel sales', litres: sales.metered.litres - sales.testing.litres, amount: sales.metered.amount - sales.testing.amount, sum: true }] : []),
  ];
}

export function allocation(total: number, credit: number, card: number, own: number) {
  // Litres have three decimals. Rounding there removes the tiny errors computers make when subtracting.
  const cash = Math.round((total - credit - card - own) * 1000) / 1000;
  return { cash, valid: [credit, card, own, cash].every((n) => Number.isFinite(n) && n >= 0) };
}
