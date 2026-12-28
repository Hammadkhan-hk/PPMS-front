import { useState } from 'react';
import { ArrowLeft, ArrowRight, HandCoins, Plus, ShoppingBag, Wallet } from 'lucide-react';
import { customerMonth } from '@/lib/api/ledger';
import { money, number, outstanding, type Row } from '@/lib/api/model';
import { formatDate, formatMonth, plural, today } from '@/lib/utils';
import { DataTable, PageHeading, Stats } from '@/components/ui/Display';
import { PageView } from '@/components/ui/PageContent';
import { AddButton, ExportButton, FilterBar, listed, total, TwoLines, type PageProps } from './shared';
import { inEnglish, ltr, t } from '@/lib/i18n';

const quantity = (litres: number, packs: number) => [litres || !packs ? t('{0} L', number(litres)) : '', packs ? plural(packs, 'pack') : ''].filter(Boolean).join(' · ');

/** What each customer bought on credit, paid back and still has to pay. */
export function IncomePage({ page }: { page: PageProps }) {
  const { db } = page;
  const [openId, setOpenId] = useState('');
  const [month, setMonth] = useState(today().slice(0, 7));
  const chosen = db.customers.find((c: Row) => c.id === openId);
  if (chosen) return <PageView view={chosen.id}><CustomerLedger page={page} customer={chosen} month={month} setMonth={setMonth} back={() => setOpenId('')} /></PageView>;

  const customers = listed(page, db.customers).map((c) => ({ customer: c, owes: outstanding(db, c), ...customerMonth(db, c, month) }));
  return <PageView view="list">
    <PageHeading title="Income" note="What customers bought on credit and what they have paid back.">
      <ExportButton onClick={() => page.exportRows('customer-ledger', inEnglish(() => customers.map((c) => ({ Customer: c.customer.name, Site: c.customer.site, Month: month, 'Bought on credit': c.credit, Received: c.received, 'Still to pay': c.owes }))))} />
      <AddButton page={page} kind="Customer" label="Add customer" />
    </PageHeading>
    <Stats items={[
      { label: 'Bought on credit', value: money(total(customers, (c) => c.credit)), icon: ShoppingBag, note: formatMonth(month) },
      { label: 'Received', value: money(total(customers, (c) => c.received)), icon: HandCoins, note: formatMonth(month) },
      { label: 'Still to pay', value: money(total(customers, (c) => c.owes)), icon: Wallet, note: 'Right now' },
    ]} />
    <section className="panel">
      <FilterBar {...page} />
      <DataTable headers={['Customer', 'Site', 'Bought on credit', 'Received', 'Still to pay', 'Actions']} empty="No customers here yet."
        rows={customers.map((c) => ({ key: c.customer.id, cells: [<TwoLines key="n" main={c.customer.name} small={ltr(c.customer.phone)} />, c.customer.site, money(c.credit), money(c.received), <strong key="o">{money(c.owes)}</strong>,
          <button key="b" className="text-button" aria-label={t('Details of {0}', c.customer.name)} onClick={() => setOpenId(c.customer.id)}>{t('Details')}<ArrowRight size={14} /></button>] }))} />
    </section>
  </PageView>;
}

type LedgerProps = { page: PageProps; customer: Row; month: string; setMonth: (month: string) => void; back: () => void };
function CustomerLedger({ page, customer, month, setMonth, back }: LedgerProps) {
  const { db } = page;
  const ledger = customerMonth(db, customer, month), owes = outstanding(db, customer), thisMonth = month === today().slice(0, 7);
  const openShift = db.shifts.some((s: Row) => s.site === customer.site && s.status === 'Open'), canReceive = openShift && owes > 0;
  const receive = (receivedOn?: string) => page.open('Transaction', { customer: customer.id, site: customer.site, type: 'Customer Payment', ...(receivedOn && { receivedOn }) });
  return <>
    <button className="text-button" onClick={back}><ArrowLeft size={16} />{t('Back to income')}</button>
    <PageHeading title={customer.name} note={[customer.contact, ltr(customer.phone), customer.site].filter(Boolean).join(' · ')}>
      <button className="button primary" disabled={!canReceive} onClick={() => receive()}><Plus size={17} />{t('Add amount received')}</button>
    </PageHeading>
    <Stats items={[
      { label: 'Bought on credit', value: money(ledger.credit), icon: ShoppingBag, note: formatMonth(month) },
      { label: 'Received', value: money(ledger.received), icon: HandCoins, note: formatMonth(month) },
      { label: 'Still to pay', value: money(owes), icon: Wallet, note: 'Right now' },
    ]} />
    <section className="panel" aria-label={t('Ledger')}>
      <div className="panel-head"><h2>{formatMonth(month)}</h2><div className="date-range"><input type="month" aria-label={t('Month')} value={month} max={today().slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} /></div></div>
      <DataTable headers={['Date', 'Credit amount', 'Product', 'Litres or packs', 'Received', 'Action']} empty="Nothing bought or paid in this month."
        rows={ledger.rows.map((r) => ({ key: r.key, cells: [formatDate(r.date), money(r.credit), r.productName || '—', r.productName ? quantity(r.litres, r.packs) : '—', money(r.received),
          <button key="b" className="text-button" disabled={!canReceive} aria-label={t('Add amount received on {0}', formatDate(r.date))} onClick={() => receive(r.date)}><Plus size={14} />{t('Add')}</button>] }))}
        footer={ledger.rows.length ? [t('Subtotal'), money(ledger.credit), '', quantity(ledger.litres, ledger.packs), money(ledger.received), ''] : undefined} />
      <div className="payment-lines ledger-total"><dl className="sheet-lines">
        {!!ledger.before && <div><dt>{t('Old balance, before {0}', formatMonth(month))}</dt><dd>{money(ledger.before)}</dd></div>}
        <div><dt>{t('Add: bought on credit in {0}', formatMonth(month))}</dt><dd>{money(ledger.credit)}</dd></div>
        <div><dt>{t('Less: received in {0}', formatMonth(month))}</dt><dd>{money(ledger.received)}</dd></div>
        <div className="sheet-sum"><dt>{thisMonth ? t('Still to pay') : t('Owed at the end of {0}', formatMonth(month))}</dt><dd>{money(ledger.after)}</dd></div>
      </dl></div>
    </section>
    <p className="helper">{!openShift ? t('Open a shift at {0} to add an amount received.', customer.site) : t('An amount received counts on the day you choose, also when that day is closed.')}</p>
  </>;
}
