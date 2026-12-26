import { useState } from 'react';
import { ArrowLeft, ArrowRight, Building2, Check, Clock, Eye, Fuel, Package, ShieldCheck, ShoppingBag, Users, Wallet } from 'lucide-react';
import { reasonText } from '@/lib/api/backend';
import { balance, money, number, outstanding, type Row } from '@/lib/api/model';
import { priceAt, priceText, siteStock } from '@/lib/api/operations';
import { canUse } from '@/lib/api/permissions';
import { formatDate } from '@/lib/utils';
import { Badge, DataTable, PageHeading, Stats } from '@/components/ui/Display';
import { PageView } from '@/components/ui/PageContent';
import { Swap } from '@/components/ui/Swap';
import { Tabs } from '@/components/ui/Tabs';
import { AddButton, ExportButton, FilterBar, listed, nameOf, RowActions, status, total, TwoLines, type PageProps } from './shared';
import { inEnglish, ltr, t } from '@/lib/i18n';

type Range = { from: string; to: string };
/** Packs at the chosen site, or at all of them. */
const packsAt = (site: string, product: Row): number => (site === 'All Sites' ? Number(product.stock) || 0 : siteStock(product, site));
const enabled = ['Active', 'Inactive'];

export function ProductsPage({ page }: { page: PageProps }) {
  const { db } = page;
  const names = ['Fuel', 'Lubricants', 'Price history'];
  const [tab, setTab] = useState(names[0]);
  const products = listed(page, db.products.filter((p: Row) => (p.category === 'Lubricant') === (tab === 'Lubricants')));
  const history = db.priceHistory.filter((r: Row) => page.site === 'All Sites' || r.site === 'All sites' || r.site === page.site);
  const exported = () => tab === 'Price history' ? history.map((r: Row) => ({ ...r, product: nameOf(db.products, r.product) }))
    : products.map((p) => ({ ...p, price: page.site === 'All Sites' ? priceText(p) : priceAt(p, page.site) }));
  return <>
    <PageHeading title="Products & Pricing">
      <ExportButton onClick={() => page.exportRows(tab === 'Price history' ? 'price-history' : 'products', inEnglish(exported))} />
      <AddButton page={page} kind="Product" label="Add product" />
    </PageHeading>
    <Tabs names={names} value={tab} onChange={setTab} />
    <section className="panel"><Swap view={tab} order={names}>
      {tab === 'Price history'
        ? <DataTable headers={['Product', 'Site', 'Old price', 'New price', 'Shift', 'Changed on', 'Changed by', 'Reason']} empty="No price changes yet."
          rows={history.map((r: Row) => ({ key: r.id, cells: [nameOf(db.products, r.product), t(r.site), money(r.old), money(r.price), r.day ? formatDate(r.day) : '—', r.at, r.by || '—', reasonText(r.reason)] }))} />
        : <>
          <FilterBar {...page} statuses={enabled} />
          <DataTable headers={['Product', 'Code', tab === 'Fuel' ? 'Sold by' : 'Pack and stock', 'Price', 'Status', 'Actions']} empty="No products here yet."
            rows={products.map((p) => ({ key: p.id, cells: [<TwoLines key="n" main={p.name} small={p.brand} />, p.code, tab === 'Fuel' ? t('Litre') : t('{0} · {1} in stock', p.pack || t('Pack'), packsAt(page.site, p)), <strong key="p">{priceText(p, page.site)}</strong>, status(p),
              <RowActions key="a" page={page} row={p} kind="Product" table="products">{canUse(page.account, 'Price') && <button className="text-button" onClick={() => page.open('Price', p, { site: page.site })}>{t('Change price')}</button>}</RowActions>] }))} />
        </>}
    </Swap></section>
  </>;
}

export function LubricantSalesPage({ page, range }: { page: PageProps; range: Range }) {
  const { db } = page;
  const product = (id: string): Row => db.products.find((p: Row) => p.id === id) || {};
  const sales = listed(page, db.sales.map((r: Row) => ({ ...r, productName: product(r.product).name })), range);
  return <>
    <PageHeading title="Lubricant Sales">
      <ExportButton onClick={() => page.exportRows('lubricant-sales', sales)} />
      <AddButton page={page} kind="Sale" label="Record sale" />
    </PageHeading>
    <Stats items={[
      { label: 'Sales', value: money(total(sales, (r) => r.qty * r.rate)), icon: Wallet },
      { label: 'Packs sold', value: total(sales, (r) => r.qty), icon: Package },
      { label: 'Packs in stock', value: total(db.products.filter((p: Row) => p.category === 'Lubricant'), (p) => packsAt(page.site, p)), icon: ShoppingBag, note: 'Right now' },
    ]} />
    <section className="panel">
      <FilterBar {...page} dates />
      <DataTable headers={['Product', 'Site', 'Date', 'Packs', 'Price', 'Total', 'Paid by', 'Actions']} empty="No lubricant sales match these filters."
        rows={sales.map((r) => ({ key: r.id, cells: [<TwoLines key="p" main={r.productName || t('Unknown product')} small={[product(r.product).brand, product(r.product).pack].filter(Boolean).join(' · ')} />, r.site, formatDate(r.date), r.qty, money(r.rate), money(r.qty * r.rate), t(r.method),
          <div key="a" className="row-actions"><button title={t('View')} aria-label={t('View sale')} onClick={() => page.view(r)}><Eye size={16} /></button></div>] }))} />
    </section>
  </>;
}

export function FacilitiesPage({ page }: { page: PageProps }) {
  const { db } = page;
  const facilities = listed(page, db.facilities);
  const bills = db.nfr.filter((r: Row) => (page.site === 'All Sites' || r.site === page.site) && r.status !== 'Void');
  return <>
    <PageHeading title="NFR Management" note="Car washes, shops, ATMs and other space rented out at your stations.">
      <ExportButton onClick={() => page.exportRows('facilities', facilities)} />
      <AddButton page={page} kind="Facility" label="Add facility" />
    </PageHeading>
    <Stats items={[
      { label: 'Facilities', value: facilities.length, icon: Building2 },
      { label: 'Occupied', value: facilities.filter((f) => f.status === 'Occupied').length, icon: Check },
      { label: 'Monthly rent', value: money(total(facilities.filter((f) => f.status === 'Occupied'), (f) => Number(f.rent) || 0)), icon: Wallet },
      { label: 'Unpaid rent', value: money(total(bills, (r) => r.amount - r.received)), icon: Clock },
    ]} />
    <section className="panel">
      <FilterBar {...page} statuses={['Occupied', 'Vacant', 'Inactive']} />
      <DataTable headers={['Facility', 'Site', 'Tenant', 'Monthly rent', 'Agreement ends', 'Status', 'Actions']} empty="No facilities here yet."
        rows={facilities.map((f) => ({ key: f.id, cells: [<TwoLines key="n" main={f.name} small={t(f.type)} />, f.site, f.tenant || '—', money(f.rent), formatDate(f.end), status(f), <RowActions key="a" page={page} row={f} kind="Facility" table="facilities" />] }))} />
    </section>
  </>;
}

export function RentPage({ page, range }: { page: PageProps; range: Range }) {
  const { db } = page;
  const bills = listed(page, db.nfr.map((r: Row) => ({ ...r, facilityName: nameOf(db.facilities, r.facility) })), range);
  return <>
    <PageHeading title="NFR Entry" note="Monthly rent billed and collected.">
      <ExportButton onClick={() => page.exportRows('rent', bills)} />
      <AddButton page={page} kind="NFR" label="Bill rent" />
    </PageHeading>
    <Stats items={[
      { label: 'Billed', value: money(total(bills, (r) => r.amount)), icon: Building2 },
      { label: 'Received', value: money(total(bills, (r) => r.received)), icon: Wallet },
      { label: 'Still owed', value: money(total(bills, (r) => r.amount - r.received)), icon: Clock },
    ]} />
    <section className="panel">
      <FilterBar {...page} dates />
      <DataTable headers={['Facility', 'Site', 'Month', 'Billed', 'Received', 'Owed', 'Status', 'Actions']} empty="No rent billed for these dates."
        rows={bills.map((r) => ({ key: r.id, cells: [<strong key="n">{r.facilityName}</strong>, r.site, r.period, money(r.amount), money(r.received), money(r.amount - r.received),
          <Badge key="s">{r.received >= r.amount ? 'Paid' : r.received ? 'Part paid' : 'Unpaid'}</Badge>,
          r.received < r.amount ? <button key="b" className="text-button" onClick={() => page.open('Rent payment', db.nfr.find((x: Row) => x.id === r.id))}>{t('Collect rent')}<ArrowRight size={14} /></button> : '—'] }))} />
    </section>
  </>;
}

export function AccountsPage({ page }: { page: PageProps }) {
  const { db, site } = page;
  const accounts = listed(page, db.accounts);
  const here = (rows: Row[]) => rows.filter((r) => (site === 'All Sites' || r.site === site) && r.status !== 'Void');
  const transactions = here(db.transactions);
  const purchases = total(transactions.filter((t) => t.type === 'Fuel Stock Receipt' && t.method === 'Credit'), (t) => t.amount);
  const paid = total(transactions.filter((t) => t.type === 'Supplier Payment'), (t) => t.amount);
  return <>
    <PageHeading title="Accounts">
      <ExportButton onClick={() => page.exportRows('accounts', accounts.map((a) => ({ ...a, balance: balance(db, a) })))} />
      <AddButton page={page} kind="Account" label="Add account" />
    </PageHeading>
    <Stats items={[
      { label: 'Cash and bank', value: money(total(accounts, (a) => balance(db, a))), icon: Wallet },
      { label: 'Cash only', value: money(total(accounts.filter((a) => a.type === 'Cash'), (a) => balance(db, a))), icon: Wallet },
      { label: 'Customers owe you', value: money(total(here(db.customers), (c) => outstanding(db, c))), icon: Users },
      { label: 'You owe suppliers', value: money(purchases - paid), icon: Building2 },
    ]} />
    <section className="panel">
      <FilterBar {...page} statuses={enabled} />
      <DataTable headers={['Account', 'Type', 'Site', 'Balance', 'Status', 'Actions']} empty="No accounts here yet."
        rows={accounts.map((a) => ({ key: a.id, cells: [<TwoLines key="n" main={a.name} small={[a.bank, a.number].filter(Boolean).join(' · ')} />, t(a.type), a.site, <strong key="b">{money(balance(db, a))}</strong>, status(a),
          <RowActions key="a" page={page} row={a} kind="Account" table="accounts"><button className="text-button" onClick={() => page.ledger(a)}>{t('Ledger')}</button></RowActions>] }))} />
    </section>
  </>;
}

export function CustomersPage({ page }: { page: PageProps }) {
  const { db } = page;
  const [openId, setOpenId] = useState('');
  const chosen = db.customers.find((c: Row) => c.id === openId);
  if (chosen) return <PageView view={chosen.id}><CustomerDetail page={page} customer={chosen} back={() => setOpenId('')} /></PageView>;

  const customers = listed(page, db.customers);
  return <PageView view="list">
    <PageHeading title="Customers">
      <ExportButton onClick={() => page.exportRows('customers', customers.map((c) => ({ ...c, outstanding: outstanding(db, c) })))} />
      <AddButton page={page} kind="Customer" label="Add customer" />
    </PageHeading>
    <Stats items={[
      { label: 'Customers', value: customers.length, icon: Users },
      { label: 'Vehicles', value: total(customers, (c) => c.vehicles?.length || 0), icon: Fuel },
      { label: 'Total owed', value: money(total(customers, (c) => outstanding(db, c))), icon: Wallet },
    ]} />
    <section className="panel">
      <FilterBar {...page} statuses={enabled} />
      <DataTable headers={['Customer', 'Contact', 'Site', 'Vehicles', 'Credit limit', 'Owes', 'Status', 'Actions']} empty="No customers here yet."
        rows={customers.map((c) => ({ key: c.id, cells: [<button key="n" className="text-button customer-name" onClick={() => setOpenId(c.id)}>{c.name}</button>, <span key="c">{c.contact}{c.phone && <small className="block muted">{ltr(c.phone)}</small>}</span>, c.site, c.vehicles?.length || 0, money(c.limit), <strong key="o">{money(outstanding(db, c))}</strong>, status(c), <RowActions key="a" page={page} row={c} kind="Customer" table="customers" />] }))} />
    </section>
  </PageView>;
}

function CustomerDetail({ page, customer, back }: { page: PageProps; customer: Row; back: () => void }) {
  const { db } = page;
  const owed = outstanding(db, customer);
  const sales = db.sales.filter((r: Row) => r.customer === customer.id && r.status !== 'Void' && !r.account).map((r: Row) => ({ ...r, type: 'Lubricant sale on credit', reference: nameOf(db.products, r.product), amount: r.qty * r.rate }));
  const entries = [...db.transactions.filter((t: Row) => t.customer === customer.id && t.status !== 'Void'), ...sales].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return <>
    <button className="text-button" onClick={back}><ArrowLeft size={16} />{t('Back to customers')}</button>
    <PageHeading title={customer.name} note={[customer.contact, ltr(customer.phone), customer.site].filter(Boolean).join(' · ')}>
      <button className="button" disabled={owed <= 0} onClick={() => page.open('Transaction', { customer: customer.id, site: customer.site, type: 'Customer Payment' })}>{t('Receive payment')}</button>
      <AddButton page={page} kind="Vehicle" label="Add vehicle" row={{ customer: customer.id, site: customer.site }} />
    </PageHeading>
    <Stats items={[
      { label: 'Owes', value: money(owed), icon: Wallet },
      { label: 'Credit limit', value: money(customer.limit), icon: ShieldCheck },
      { label: 'Credit left', value: money(customer.limit - owed), icon: Wallet },
    ]} />
    <section className="panel"><div className="panel-head"><h2>{t('Vehicles')}</h2></div>
      <DataTable headers={['Registration', 'Type', 'Driver', 'Phone']} empty="No vehicles added yet." rows={(customer.vehicles || []).map((v: Row) => ({ key: v.id, cells: [v.registration, t(v.type), v.driver || '—', ltr(v.phone) || '—'] }))} />
    </section>
    <section className="panel section-gap"><div className="panel-head"><h2>{t('Credit sales and payments')}</h2></div>
      <DataTable headers={['Date', 'Type', 'Reference', 'Litres or packs', 'Amount']} empty="No credit sales or payments yet." rows={entries.map((entry) => ({ key: entry.id, cells: [formatDate(entry.date), t(entry.type), entry.reference, entry.qty ? number(entry.qty) : '—', money(entry.amount)] }))} />
    </section>
  </>;
}
