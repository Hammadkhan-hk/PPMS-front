import {siteStock} from './manager';
import { Row, liters, revenue } from './model';

export const receiptPages = ['Receive Petrol', 'Receive Diesel', 'Receive Lubricants'];
export function fuelKind(product: Row) {
  if (product.category === 'Lubricant') return 'Receive Lubricants';
  return /diesel|\b(hsd|lsd|ldo)\b/i.test(product.name + ' ' + product.code) ? 'Receive Diesel' : 'Receive Petrol';
}
export function shiftOrder(a: Row, b: Row) {
  return b.date.localeCompare(a.date) || String(b.start || '').localeCompare(String(a.start || '')) || String(b.end || '').localeCompare(String(a.end || ''));
}
export function lastOperatingDay(shifts: Row[], site: string) {
  const closed = shifts.filter(s => s.status === 'Closed' && (site === 'All Sites' || s.site === site));
  const date = closed.reduce((latest, s) => s.date > latest ? s.date : latest, '');
  return {date, ids: new Set(closed.filter(s => s.date === date).map(s => s.id))};
}
export function lastSales(db: Row, site: string) {
  const latest = new Map<string, Row>();
  for (const s of db.shifts.filter((s: Row) => s.status === 'Closed' && (site === 'All Sites' || s.site === site)).sort(shiftOrder)) {
    if (!latest.has(s.site)) latest.set(s.site, s);
  }
  const shifts = [...latest.values()];
  const ids = new Set(shifts.map(s => s.id));
  return {shifts, total: salesForShifts(db, ids)};
}
export function salesForShifts(db: Row, ids: Set<string>) {
  const sum = (records: Row[], value: (r: Row) => number) => records.reduce((n, r) => n + (ids.has(r.shift) && r.status !== 'Void' ? value(r) : 0), 0);
  return sum(db.meters, revenue) + sum(db.sales, r => r.qty * r.rate) + sum(db.nfr, r => r.amount);
}
export function receivedLitres(db: Row, tank: string, shift?: string) {
  return [...db.transactions.filter((r: Row) => r.type === 'Fuel Stock Receipt'), ...(db.receipts || [])]
    .filter(r => r.tank === tank && r.shift === shift && r.status !== 'Void')
    .reduce((sum, r) => sum + Number(r.qty), 0);
}
export function fuelReceiptAmounts(productQty: number, requiredDip: number, actualDip: number, orderQty: number) {
  if (![productQty,requiredDip,actualDip,orderQty].every(Number.isFinite) || productQty<=0 || requiredDip<=0 || actualDip<0 || orderQty<=0) {
    throw Error('Enter positive product quantity, order quantity and required dip. Actual dip must be zero or greater.');
  }
  const qty=productQty/requiredDip*actualDip;
  return {dipDifference:actualDip-requiredDip,qty,shortageExcess:qty-orderQty};
}
export function postReceipt(db: Row, entry: Row) {
  if (db.receipts?.some((r:Row)=>r.id===entry.id)) return db;
  if (entry.kind!=='Receive Lubricants') {
    if (!entry.vehicleNumber?.trim() || !entry.orderRef?.trim() || !entry.invoiceNumber?.trim() || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(entry.arrivalTime||'') || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(entry.dipTime||'')) {
      throw Error('Enter vehicle, order and invoice numbers, arrival time and dip time.');
    }
    entry={...entry,...fuelReceiptAmounts(entry.productQty,entry.requiredDip,entry.actualDip,entry.orderQty)};
  }
  const product = db.products.find((p: Row) => p.id === entry.product && p.status === 'Active');
  if (!product || fuelKind(product) !== entry.kind) throw Error('Choose an active product for this receipt.');
  if (!entry.date) throw Error('Enter the receiving date.');
  if (entry.kind==='Receive Lubricants' && (!entry.party || !entry.reference)) throw Error('Enter the supplier and delivery reference.');
  if (!(Number.isFinite(entry.qty) && entry.qty >= 0)) throw Error('Enter the quantity actually received.');
  const shift = db.shifts.find((s: Row) => s.site === entry.site && s.status === 'Open');
  if (!shift) throw Error('Open a shift for this site before receiving stock.');
  const pack = entry.kind === 'Receive Lubricants';
  const tank = db.tanks.find((t: Row) => t.site === entry.site && t.id === entry.tank && t.product === product.id);
  if (pack && !Number.isSafeInteger(entry.qty)) throw Error('Enter a whole number of packs.');
  if (!pack) {
    if (!tank) throw Error('Choose a matching destination tank.');
    const sold = db.meters.filter((m: Row) => m.shift === shift.id && m.tank === tank.id).reduce((n: number, r: Row) => n + liters(r), 0);
    if (Number(tank.opening) + receivedLitres(db, tank.id, shift.id) - sold + entry.qty > tank.capacity) throw Error('The quantity exceeds the available tank capacity.');
  }
  const next = structuredClone(db);
  next.receipts ??= [];
  if (next.receipts.some((r: Row) => r.id === entry.id)) return next;
  next.receipts.unshift({ ...entry, organizationId: entry.organizationId || shift.organizationId, shift: shift.id, businessDate: shift.date, productName: product.name, pack: pack ? product.pack : '', tankName: tank?.name, status: 'Posted' });
  if (pack) {
    const item=next.products.find((p:Row)=>p.id===product.id);
    item.stock=Number(product.stock||0)+entry.qty;
    item.stockBySite={...item.stockBySite,[entry.site]:siteStock(db,entry.site,item.id)+entry.qty};
  }
  return next;
}
export function allocation(total: number, credit: number, card: number, own: number) {
  const cash = Math.round((total - credit - card - own) * 100) / 100;
  return { cash, valid: [credit,card,own,cash].every(n => Number.isFinite(n) && n >= 0) };
}
