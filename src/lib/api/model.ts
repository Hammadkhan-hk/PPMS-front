export type Row = Record<string, any>;

// Amounts are kept exactly as entered and shown in full, so a list always adds up to its total.
const shown = (n: number, most: number) => (n || 0).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: most });
export const money = (n: number) => 'Rs ' + shown(n, 7);
export const number = (n: number) => shown(n, 3);
export const liters = (r: Row) => r.closing - r.opening - r.testing;
export const revenue = (r: Row) => liters(r) * r.rate;

const moneyOut = ['Expense', 'Fuel Stock Receipt', 'Supplier Payment', 'Transfer'];
const moneyIn = ['Customer Payment', 'Fuel Collection', 'Adjustment'];
const live = (rows: Row[]) => rows.filter((r) => r.status !== 'Void');

export function balance(db: Row, a: Row): number {
  let total = Number(a.opening) || 0;
  for (const t of live(db.transactions)) {
    if (t.account === a.id) total += moneyOut.includes(t.type) ? -t.amount : moneyIn.includes(t.type) ? t.amount : 0;
    if (t.type === 'Transfer' && t.destination === a.id) total += t.amount;
  }
  for (const r of live(db.sales)) if (r.account === a.id) total += r.qty * r.rate;
  for (const r of live(db.rentPayments)) if (r.account === a.id) total += r.amount;
  return total;
}

export function outstanding(db: Row, c: Row): number {
  let total = Number(c.opening) || 0;
  for (const t of live(db.transactions)) if (t.customer === c.id) total += t.type === 'Customer Credit Fuel Sale' ? t.amount : t.type === 'Customer Payment' ? -t.amount : 0;
  for (const r of live(db.sales)) if (r.customer === c.id && !r.account) total += r.qty * r.rate;
  return total;
}
