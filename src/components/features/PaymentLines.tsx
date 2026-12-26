import { money, number } from '@/lib/api/model';
import { paymentLines, type SalesByPayment } from '@/lib/api/operations';

/** How a closed or open shift's fuel was paid for, down to the cash left after expenses. */
export function PaymentLines({ sales, expenses }: { sales: SalesByPayment; expenses: number }) {
  return <>
    <dl className="sheet-lines">
      {paymentLines(sales).map((line) => <div key={line.label} className={line.sum ? 'sheet-sum' : undefined}><dt>{line.label}<small>{number(line.litres)} L</small></dt><dd>{money(line.amount)}</dd></div>)}
      <div><dt>Less: expenses</dt><dd>{money(expenses)}</dd></div>
      <div className="sheet-sum"><dt>Net cash after expenses</dt><dd>{money(sales.cash.amount - expenses)}</dd></div>
    </dl>
    {sales.unsaved && <p className="sheet-none">No sales breakdown was saved, so this fuel counts as cash.</p>}
  </>;
}
