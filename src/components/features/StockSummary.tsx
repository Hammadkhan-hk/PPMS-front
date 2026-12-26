import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { fuelColor, money, number, type Row } from '@/lib/api/model';
import type { MoneyFlow, StockRow } from '@/lib/api/stockReport';
import { GainLoss } from './pages/shared';
import { signed, t } from '@/lib/i18n';

const share = (litres: number, capacity: number) => Math.min(100, Math.max(0, (litres / capacity) * 100)) + '%';
export const percentText = (percent: number | null) => (percent == null ? '' : t('{0}% of sales', signed((percent > 0 ? '+' : '') + percent.toFixed(2))));

/** One line per tank. The bar is the tank: it starts at the opening level and settles at the closing level. */
export function StockTable({ db, rows, showSite, totals }: { db: Row; rows: StockRow[]; showSite?: boolean; totals?: { opening: number; received: number; sold: number; closing: number; variance: number | null } }) {
  if (!rows.length) return <div className="report-empty" role="status"><strong>{t('No tank stock')}</strong><p>{t('No shift was opened on these dates.')}</p></div>;
  return (
    <div className="table-scroll">
      <table className="stock-table">
        <thead><tr>{['Tank', 'Level', 'Opening', 'Received', 'Sold and testing', 'Closing', 'Gain or loss'].map((name) => <th key={name}>{t(name)}</th>)}</tr></thead>
        <tbody>{rows.map((tank) => (
          <tr key={tank.id}>
            <td><strong>{tank.name}</strong><small>{tank.productName}{showSite && ', ' + tank.site}</small></td>
            <td data-label={t('Level')}>
              <div className="stock-level" key={tank.opening + '|' + tank.closing} style={{ '--from': share(tank.opening + tank.received, tank.capacity), '--to': share(tank.closing, tank.capacity), '--fuel': fuelColor(db, tank.product) } as React.CSSProperties}><i /></div>
              <small>{t('{0}% of {1} L', ((tank.closing / tank.capacity) * 100).toFixed(1), number(tank.capacity))}</small>
            </td>
            <td data-label={t('Opening')}>{number(tank.opening)}</td>
            <td data-label={t('Received')}>{number(tank.received)}</td>
            <td data-label={t('Sold and testing')}>{number(tank.sold)}</td>
            <td data-label={t('Closing')}><strong>{number(tank.closing)}</strong><small>{!tank.measured ? t('Expected, no dip yet') : tank.dipMm != null ? t('Dip {0} mm', number(tank.dipMm)) : t('Dip')}</small></td>
            <td data-label={t('Gain or loss')}>{tank.variance == null ? t('Not measured') : <><GainLoss litres={tank.variance} /><small>{percentText(tank.percent)}</small></>}</td>
          </tr>))}
        </tbody>
        {totals && rows.length > 1 && <tfoot><tr><td>{t('All tanks')}</td><td /><td data-label={t('Opening')}>{number(totals.opening)}</td><td data-label={t('Received')}>{number(totals.received)}</td><td data-label={t('Sold and testing')}>{number(totals.sold)}</td><td data-label={t('Closing')}>{number(totals.closing)}</td><td data-label={t('Gain or loss')}>{totals.variance == null ? t('Not measured') : <GainLoss litres={totals.variance} />}</td></tr></tfoot>}
      </table>
    </div>
  );
}

/** Opening balance, what came in, what went out, closing balance. */
export function MoneyStrip({ flow }: { flow: MoneyFlow }) {
  return (
    <dl className="money-strip">
      <div><dt>{t('Opening balance')}</dt><dd>{money(flow.opening)}</dd></div>
      <div><dt><ArrowDownLeft size={16} aria-hidden="true" />{t('Money in')}</dt><dd className="gain-loss gain">{money(flow.moneyIn)}</dd></div>
      <div><dt><ArrowUpRight size={16} aria-hidden="true" />{t('Money out')}</dt><dd className="gain-loss loss">{money(flow.moneyOut)}</dd></div>
      <div><dt>{t('Closing balance')}</dt><dd>{money(flow.closing)}</dd><dd className="money-split">{t('Cash {0}', money(flow.cash))}<br />{t('Bank {0}', money(flow.bank))}</dd></div>
    </dl>
  );
}
