import { revenue, type Row } from './model';
import type { DateRange } from './dashboard';
import { businessDate, inReportRange } from './reportRange';

const sum = (rows: Row[], value: (r: Row) => number) => rows.reduce((total, r) => total + value(r), 0);

/** The choices in the expense form, as on the pump's own daily expense sheet. The database keeps the same list. */
export const expenseGroups: { name: string; types: string[] }[] = [
  { name: 'Running costs', types: ['Office', 'Maintenance', 'General supplies', 'Stationery', 'Site bike fuel', 'IT and communication', 'Sales promotion', 'Charity', 'Cash van', 'Construction', 'Head office', 'Franchise fee', 'Government fees', 'Social security'] },
  { name: 'Staff', types: ['Staff salary', 'Eid allowance', 'Sales target reward', 'Volume incentive', 'KPI reward'] },
  { name: 'Discounts and rate differences', types: ['Petrol discount', 'Diesel discount', 'Lubricant discount', 'Petrol rate difference', 'Diesel rate difference', 'Hi-Octane rate difference'] },
  { name: 'Paid by bank, card or phone', types: ['Bank transfer', 'JazzCash', 'Easypaisa', 'Fuel card', 'Credit card', 'QR code'] },
  { name: 'Anything else', types: ['Other'] },
];
export const expenseTypes = expenseGroups.flatMap((group) => group.types);
/** Someone who pays by bank, card or phone is not an expense that needs a description. */
export const needsDescription = (type: string) => !expenseGroups[3].types.includes(type);

/** What to write for a type, shown under the description. */
export const expenseHints: Record<string, string> = {
  'Office': 'For example: tea and cleaning for the office',
  'Maintenance': 'For example: nozzle repair on machine 2',
  'General supplies': 'For example: water bill for August',
  'IT and communication': 'For example: charging cable for the card machine',
  'Construction': 'For example: contractor and the work done',
  'Government fees': 'For example: which fee and for which month',
  'Social security': 'For example: contribution for August',
  'Staff salary': 'Write who was paid, and say if it is an advance.',
  'Eid allowance': 'Write who was paid.',
  'Sales target reward': 'Write who was paid.',
  'Volume incentive': 'Write who was paid.',
  'KPI reward': 'Write who was paid.',
  'Petrol discount': 'Write who got the discount, the litres and the discount per litre.',
  'Diesel discount': 'Write who got the discount, the litres and the discount per litre.',
  'Lubricant discount': 'Write who got the discount and on which product.',
  'Petrol rate difference': 'Write the litres, the old price and the new price.',
  'Diesel rate difference': 'Write the litres, the old price and the new price.',
  'Hi-Octane rate difference': 'Write the litres, the old price and the new price.',
  'Bank transfer': 'For example: who paid, and into which bank',
  'Credit card': 'Enter the full card machine sale. The bank keeps its commission out of this amount, so do not add the commission as another expense.',
};

/** Descriptions already used for this type at this site, the latest first. */
export function pastDescriptions(db: Row, site: string, type: string): string[] {
  const used = db.transactions.filter((r: Row) => r.type === 'Expense' && r.site === site && r.category === type && r.party && r.status !== 'Void');
  return [...new Set<string>(used.sort((a: Row, b: Row) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))).map((r: Row) => r.party))].slice(0, 8);
}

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
  /** Part of the sale, but it never reached the drawer: rent not received in cash, and lubricants paid by bank. Sales saved before 2026-12-29 have an account, later ones only how they were paid. */
  const notInCash = rentBilled - sum(rent.filter((r) => billed.has(r.bill)), (r) => r.amount) + sum(sales.filter((r) => r.account ? !cashAccounts.has(r.account) : r.method === 'Bank'), (r) => r.qty * r.rate);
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
