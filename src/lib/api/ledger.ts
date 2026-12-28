import { creditPurchases } from './cash';
import type { Row } from './model';
import { businessDate } from './reportRange';

export type LedgerRow = { key: string; date: string; productName: string; credit: number; litres: number; packs: number; received: number };

/** One customer's month: a line per day and product, with the money received that day on the day's first line. */
export function customerMonth(db: Row, customer: Row, month: string) {
  const own = (r: Row) => r.customer === customer.id && r.status !== 'Void';
  const bought = creditPurchases(db).filter(own);
  const paid: Row[] = db.transactions.filter((r: Row) => r.type === 'Customer Payment' && own(r)).map((r: Row) => ({ ...r, date: businessDate(db, r) }));
  const add = (rows: { [key: string]: any }[], key: string): number => rows.reduce((n, r) => n + Number(r[key]), 0);
  const earlier = (r: Row) => r.date.slice(0, 7) < month, inMonth = (r: Row) => r.date.slice(0, 7) === month;

  const lines = new Map<string, LedgerRow>();
  // Records arrive newest first, so the day's first purchase comes first here.
  for (const r of bought.filter(inMonth).reverse()) {
    const key = r.date + '|' + r.product, line = lines.get(key) || { key, date: r.date, productName: r.productName, credit: 0, litres: 0, packs: 0, received: 0 };
    lines.set(key, { ...line, credit: line.credit + r.amount, litres: line.litres + r.litres, packs: line.packs + r.packs });
  }
  for (const r of paid.filter(inMonth)) {
    const line = [...lines.values()].find((l) => l.date === r.date) || { key: r.date, date: r.date, productName: '', credit: 0, litres: 0, packs: 0, received: 0 };
    lines.set(line.key, { ...line, received: line.received + r.amount });
  }
  const rows = [...lines.values()].sort((a, b) => a.date.localeCompare(b.date));
  const before = (Number(customer.opening) || 0) + add(bought.filter(earlier), 'amount') - add(paid.filter(earlier), 'amount');
  const credit = add(rows, 'credit'), received = add(rows, 'received');
  return { rows, before, credit, received, litres: add(rows, 'litres'), packs: add(rows, 'packs'), after: before + credit - received };
}
