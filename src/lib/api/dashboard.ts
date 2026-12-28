import { balance, fuelColor, liters, number, outstanding, productColors, type Row } from './model';
import { cashInHand } from './cash';
import { t } from '../i18n';
import { plural } from '../utils';
import { fuelSales } from './operations';
import { businessDate, countingShift, inReportRange } from './reportRange';

export type DateRange = { from: string; to: string; shiftIds?: Set<string> };

const sum = (rows: Row[], value: (r: Row) => number) => rows.reduce((total, r) => total + value(r), 0);

/** Every figure shown on both dashboards, for one site (or all of them) and one date range. */
export function dashboardFigures(db: Row, site: string, { from, to, shiftIds }: DateRange) {
  const inPeriod = (rows: Row[]) => rows.filter((r) => inReportRange(db, r, site, from, to, shiftIds));
  const meters = inPeriod(db.meters), transactions = inPeriod(db.transactions);
  const expenseRows = transactions.filter((r) => r.type === 'Expense');
  const cash = cashInHand(db, site, { from, to, shiftIds }), { fuel, lubricants, rentBilled: rent } = cash;
  const packs = sum(inPeriod(db.sales), (r) => r.qty);

  // Balances are positions on the last day of the range, so they include everything before it too.
  const upToEnd = (r: Row) => {
    const date = businessDate(db, r);
    return r.status !== 'Void' && (site === 'All Sites' || r.site === site) && (!date || date <= to)
      && (!shiftIds || !r.shift || date < to || shiftIds.has(countingShift(db, r)!));
  };
  const ledger = { ...db, transactions: db.transactions.filter(upToEnd), sales: db.sales.filter(upToEnd), rentPayments: db.rentPayments.filter(upToEnd) };

  return {
    meters,
    transactions,
    shifts: inPeriod(db.shifts),
    volume: sum(meters, liters),
    total: cash.income,
    cash,
    expenses: cash.expenses,
    expenseCount: expenseRows.length,
    funds: sum(db.accounts.filter(upToEnd), (a) => balance(ledger, a)),
    credit: sum(db.customers.filter(upToEnd), (c) => outstanding(ledger, c)),
    /** Sales by product. The lines always add up to the sales total. */
    salesLines: [
      ...fuelSales(db, site, meters).map(({ id, name, amount, litres }) => ({ name, amount, quantity: t('{0} L', number(litres)), color: fuelColor(db, id) })),
      { name: t('Lubricants'), amount: lubricants, quantity: plural(packs, 'pack'), color: productColors.lubricants },
      ...(rent ? [{ name: t('Non-fuel'), amount: rent, quantity: t('Rent billed'), color: productColors.nonFuel }] : []),
    ],
    mix: [
      { name: t('Fuel'), value: fuel, color: 'var(--chart-one)' },
      { name: t('Lubricants'), value: lubricants, color: productColors.lubricants },
      { name: t('Non-fuel'), value: rent, color: productColors.nonFuel },
    ],
  };
}
export type DashboardFigures = ReturnType<typeof dashboardFigures>;
