import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { fuelColor, money, number, type Row } from '@/lib/api/model';
import type { MoneyFlow, StockRow } from '@/lib/api/stockReport';
import { GainLoss } from './pages/shared';

const share = (litres: number, capacity: number) => Math.min(100, Math.max(0, (litres / capacity) * 100)) + '%';
export const percentText = (percent: number | null) => (percent == null ? '' : (percent > 0 ? '+' : '') + percent.toFixed(2) + '% of sales');

/** One line per tank. The bar is the tank: it starts at the opening level and settles at the closing level. */
export function StockTable({ db, rows, showSite, totals }: { db: Row; rows: StockRow[]; showSite?: boolean; totals?: { opening: number; received: number; sold: number; closing: number; variance: number | null } }) {
  if (!rows.length) return <div className="report-empty" role="status"><strong>No tank stock</strong><p>No shift was opened on these dates.</p></div>;
  return (
    <div className="table-scroll">
      <table className="stock-table">
        <thead><tr>{['Tank', 'Level', 'Opening', 'Received', 'Sold and testing', 'Closing', 'Gain or loss'].map((name) => <th key={name}>{name}</th>)}</tr></thead>
        <tbody>{rows.map((t) => (
          <tr key={t.id}>
            <td><strong>{t.name}</strong><small>{t.productName}{showSite && ', ' + t.site}</small></td>
            <td data-label="Level">
              <div className="stock-level" key={t.opening + '|' + t.closing} style={{ '--from': share(t.opening + t.received, t.capacity), '--to': share(t.closing, t.capacity), '--fuel': fuelColor(db, t.product) } as React.CSSProperties}><i /></div>
              <small>{((t.closing / t.capacity) * 100).toFixed(1)}% of {number(t.capacity)} L</small>
            </td>
            <td data-label="Opening">{number(t.opening)}</td>
            <td data-label="Received">{number(t.received)}</td>
            <td data-label="Sold and testing">{number(t.sold)}</td>
            <td data-label="Closing"><strong>{number(t.closing)}</strong><small>{!t.measured ? 'Expected, no dip yet' : t.dipMm != null ? `Dip ${number(t.dipMm)} mm` : 'Dip'}</small></td>
            <td data-label="Gain or loss">{t.variance == null ? 'Not measured' : <><GainLoss litres={t.variance} /><small>{percentText(t.percent)}</small></>}</td>
          </tr>))}
        </tbody>
        {totals && rows.length > 1 && <tfoot><tr><td>All tanks</td><td /><td data-label="Opening">{number(totals.opening)}</td><td data-label="Received">{number(totals.received)}</td><td data-label="Sold and testing">{number(totals.sold)}</td><td data-label="Closing">{number(totals.closing)}</td><td data-label="Gain or loss">{totals.variance == null ? 'Not measured' : <GainLoss litres={totals.variance} />}</td></tr></tfoot>}
      </table>
    </div>
  );
}

/** Opening balance, what came in, what went out, closing balance. */
export function MoneyStrip({ flow }: { flow: MoneyFlow }) {
  return (
    <dl className="money-strip">
      <div><dt>Opening balance</dt><dd>{money(flow.opening)}</dd></div>
      <div><dt><ArrowDownLeft size={16} aria-hidden="true" />Money in</dt><dd className="gain-loss gain">{money(flow.moneyIn)}</dd></div>
      <div><dt><ArrowUpRight size={16} aria-hidden="true" />Money out</dt><dd className="gain-loss loss">{money(flow.moneyOut)}</dd></div>
      <div><dt>Closing balance</dt><dd>{money(flow.closing)}</dd><dd className="money-split">Cash {money(flow.cash)}<br />Bank {money(flow.bank)}</dd></div>
    </dl>
  );
}
