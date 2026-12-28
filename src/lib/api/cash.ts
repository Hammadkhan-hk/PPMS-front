import { revenue, type Row } from './model';
import type { DateRange } from './dashboard';
import { businessDate, inReportRange } from './reportRange';

const sum = (rows: Row[], value: (r: Row) => number) => rows.reduce((total, r) => total + value(r), 0);

/** The choices in the expense form. The database keeps the same list. */
export const expenseTypes = ['Office', 'Maintenance', 'Bank transfer', 'JazzCash', 'Easypaisa', 'Fuel card', 'Credit card', 'QR code', 'Other'];

/** Everything customers took on credit, fuel and lubricants alike, in the order the records come. `litres` is for fuel, `packs` for lubricants. */
export function creditPurchases(db: Row): Row[] {
  const line = (r: Row, more: Row): Row => ({ ...r, ...more, date: businessDate(db, r), customerName: db.customers.find((c: Row) => c.id === r.customer)?.name || r.party || '—', productName: db.products.find((p: Row) => p.id === r.product)?.name || '—' });
  return [
    ...db.transactions.filter((r: Row) => r.type === 'Customer Credit Fuel Sale').map((r: Row) => line(r, { litres: r.qty, packs: 0 })),
    ...db.sales.filter((r: Row) => r.customer && !r.account).map((r: Row) => line(r, { litres: 0, packs: r.qty, amount: r.qty * r.rate })),
  ];
}

/** Cash in hand: the total sale, less expenses and what customers took on credit, with the cash customers paid back. */
export function cashInHand(db: Row, site: string, { from, to, shiftIds }: DateRange) {
  const inPeriod = (rows: Row[]) => rows.filter((r) => inReportRange(db, r, site, from, to, shiftIds));
  const cashAccounts = new Set(db.accounts.filter((a: Row) => a.type === 'Cash').map((a: Row) => a.id));
  const transactions = inPeriod(db.transactions), sales = inPeriod(db.sales), bills = inPeriod(db.nfr), rent = inPeriod(db.rentPayments).filter((r) => cashAccounts.has(r.account));
  const billed = new Set(bills.map((r) => r.id));
  const fuel = sum(inPeriod(db.meters), revenue), lubricants = sum(sales, (r) => r.qty * r.rate), rentBilled = sum(bills, (r) => r.amount);
  const income = fuel + lubricants + rentBilled;
  const expenses = sum(transactions.filter((r) => r.type === 'Expense'), (r) => r.amount);
  const credit = sum(inPeriod(creditPurchases(db)), (r) => r.amount);
  /** Part of the sale, but it never reached the drawer: rent not received in cash, and lubricants paid into a bank account. */
  const notInCash = rentBilled - sum(rent.filter((r) => billed.has(r.bill)), (r) => r.amount) + sum(sales.filter((r) => r.account && !cashAccounts.has(r.account)), (r) => r.qty * r.rate);
  const fromCustomers = sum(transactions.filter((r) => r.type === 'Customer Payment' && cashAccounts.has(r.account)), (r) => r.amount);
  const earlierRent = sum(rent.filter((r) => !billed.has(r.bill)), (r) => r.amount);
  return { fuel, lubricants, rentBilled, income, expenses, credit, notInCash, fromCustomers, earlierRent, inHand: income - expenses - credit - notInCash + fromCustomers + earlierRent };
}
export type CashInHand = ReturnType<typeof cashInHand>;

/** The lines a report shows, in order. The screen and the PDF both use this. Those with `less` are taken off, and the first ones always come to the last. */
export function cashLines(cash: CashInHand): { label: string; amount: number; less?: boolean; sum?: boolean }[] {
  return [
    { label: 'Income (total sale)', amount: cash.income },
    { label: 'Less: expenses', amount: cash.expenses, less: true },
    { label: 'Less: credit parties', amount: cash.credit, less: true },
    ...(cash.notInCash ? [{ label: 'Less: rent and lubricants not received in cash', amount: cash.notInCash, less: true }] : []),
    { label: 'Add: cash received from customers', amount: cash.fromCustomers },
    ...(cash.earlierRent ? [{ label: 'Add: cash received for earlier rent', amount: cash.earlierRent }] : []),
    { label: 'Cash in hand', amount: cash.inHand, sum: true },
  ];
}
