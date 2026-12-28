import { useState } from 'react';
import { Plus, Receipt, Users, Wallet } from 'lucide-react';
import { cashInHand, creditPurchases } from '@/lib/api/cash';
import { dashboardFigures } from '@/lib/api/dashboard';
import { money, number, type Row } from '@/lib/api/model';
import { shiftOrder } from '@/lib/api/operations';
import { isManager } from '@/lib/api/permissions';
import { formatDate, plural } from '@/lib/utils';
import { DataTable, PageHeading, Stats } from '@/components/ui/Display';
import { PageView } from '@/components/ui/PageContent';
import { Select } from '@/components/ui/Select';
import { CashLines } from '../CashLines';
import { SalesByProduct } from '../Charts';
import { TwoLines, type PageProps } from './shared';
import { t } from '@/lib/i18n';

/** What comes off a shift's sale: expenses, and what credit parties took. */
export function ExpensePage({ page }: { page: PageProps }) {
  const { db } = page;
  const [chosen, setChosen] = useState(page.shiftSite);
  const site = page.site === 'All Sites' ? chosen : page.site;
  const shifts: Row[] = db.shifts.filter((s: Row) => s.site === site && (!isManager(page.account) || s.status === 'Open')).sort(shiftOrder);
  const [selected, setSelected] = useState('');
  const shift = shifts.find((s) => s.id === selected) || shifts[0];
  return <>
    <PageHeading title="Expense" note="Everything here comes off the sale, not off an account." />
    <section className="panel"><div className="filterbar"><div className="filter-right sales-filters">
      {page.site === 'All Sites' && <label>{t('Site')}<Select value={site} onChange={setChosen} options={page.sites} /></label>}
      <label>{t('Shift at {0}', site)}<Select value={shift?.id || ''} onChange={setSelected} placeholder="No shifts yet" options={shifts.map((s) => ({ id: s.id, name: formatDate(s.date), note: t(s.status) }))} /></label>
    </div></div>{!shift && <div className="empty">{t('No shifts recorded for this site.')}</div>}</section>
    {shift && <PageView soft view={shift.id}><ShiftExpenses page={page} shift={shift} /></PageView>}
  </>;
}

function ShiftExpenses({ page, shift }: { page: PageProps; shift: Row }) {
  const { db } = page, open = shift.status === 'Open';
  const range = { from: shift.date, to: shift.date, shiftIds: new Set<string>([shift.id]) };
  const { salesLines } = dashboardFigures(db, shift.site, range), cash = cashInHand(db, shift.site, range);
  const own = (r: Row) => r.shift === shift.id && r.status !== 'Void';
  const expenses: Row[] = db.transactions.filter((r: Row) => r.type === 'Expense' && own(r)), credit = creditPurchases(db).filter(own);
  return <>
    <Stats items={[
      { label: 'Income', value: money(cash.income), icon: Wallet, note: 'Total sale' },
      { label: 'Expenses', value: money(cash.expenses), icon: Receipt },
      { label: 'Credit parties', value: money(cash.credit), icon: Users },
      { label: 'Cash in hand', value: money(cash.inHand), icon: Wallet, note: 'What should be in the drawer' },
    ]} />
    <SalesByProduct lines={salesLines} total={cash.income} />
    <section className="panel section-gap" aria-label={t('Expenses')}>
      <div className="panel-head"><h2>{t('Expenses')}</h2><button className="button primary" disabled={!open} onClick={() => page.open('Transaction', { site: shift.site, type: 'Expense' }, { expenseShift: shift.id })}><Plus size={17} />{t('Add expense')}</button></div>
      <DataTable headers={['Type of expense', 'What for', 'Reference', 'Amount']} empty="No expenses recorded for this shift."
        rows={expenses.map((r) => ({ key: r.id, cells: [<strong key="t">{t(r.category || 'Other')}</strong>, <TwoLines key="p" main={r.party || '—'} small={r.notes} />, r.reference, money(r.amount)] }))}
        footer={expenses.length ? [t('Total'), '', '', money(cash.expenses)] : undefined} />
    </section>
    <section className="panel section-gap" aria-label={t('Credit parties')}>
      <div className="panel-head"><h2>{t('Credit parties')}</h2><button className="button primary" disabled={!open} onClick={() => page.open('Credit purchase', { site: shift.site })}><Plus size={17} />{t('Add credit purchase')}</button></div>
      <DataTable headers={['Customer', 'Product', 'Litres or packs', 'Rate', 'Amount']} empty="Nobody bought on credit in this shift."
        rows={credit.map((r) => ({ key: r.id, cells: [<TwoLines key="c" main={r.customerName} small={r.reference} />, r.productName, r.packs ? plural(r.packs, 'pack') : t('{0} L', number(r.litres)), money(r.rate), money(r.amount)] }))}
        footer={credit.length ? [t('Total'), '', '', '', money(cash.credit)] : undefined} />
    </section>
    <section className="panel section-gap" aria-label={t('Cash in hand')}>
      <div className="panel-head"><h2>{t('Cash in hand')}</h2></div>
      <div className="payment-lines"><CashLines cash={cash} /></div>
    </section>
    <p className="helper">{open ? t('Income grows as meter readings are recorded. Testing is already left out.') : t('This shift is closed. Reopen it to add or void entries.')}</p>
  </>;
}
