import { liters, money, revenue, type Row } from './model';

export const fuelKind = (product: Row) => 'Receive ' + (product.category === 'Lubricant' ? 'Lubricants' : product.fuelType);

export function shiftOrder(a: Row, b: Row) {
  return b.date.localeCompare(a.date) || String(b.start || '').localeCompare(String(a.start || ''));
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
  const sold = inShift(db.meters).reduce((n, r) => n + liters(r), 0);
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

export function allocation(total: number, credit: number, card: number, own: number) {
  // Litres have three decimals. Rounding there removes the tiny errors computers make when subtracting.
  const cash = Math.round((total - credit - card - own) * 1000) / 1000;
  return { cash, valid: [credit, card, own, cash].every((n) => Number.isFinite(n) && n >= 0) };
}
