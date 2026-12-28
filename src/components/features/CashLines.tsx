import { money } from '@/lib/api/model';
import { cashLines, type CashInHand } from '@/lib/api/cash';
import { t } from '@/lib/i18n';

/** From the total sale down to the cash in hand. */
export function CashLines({ cash }: { cash: CashInHand }) {
  return <dl className="sheet-lines">{cashLines(cash).map((line) => <div key={line.label} className={line.sum ? 'sheet-sum' : undefined}><dt>{t(line.label)}</dt><dd>{money(line.amount)}</dd></div>)}</dl>;
}
