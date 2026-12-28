'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Bell, Building2, CalendarClock, Check, ClipboardList, Droplets, FileText, Fuel, HandCoins, History, LayoutDashboard, LogOut, MapPin, Menu, Moon, Package, Receipt, Settings, ShoppingBag, Sun, UserRoundCog, Users, Wallet, type LucideIcon } from 'lucide-react';
import { usePPMSViewModel } from '@/hooks/usePPMSViewModel';
import { saveEntry } from '@/lib/api/backend';
import type { Row } from '@/lib/api/model';
import { canOpen, isManager, isSuperAdmin, needsShift, receiptPages, roleName } from '@/lib/api/permissions';
import { presetRange } from '@/lib/api/reportRange';
import { addDays, formatDate, initials, toCsv, today } from '@/lib/utils';
import { FormError, PageHeading } from '@/components/ui/Display';
import { Drawer } from '@/components/ui/Drawer';
import { PageContent } from '@/components/ui/PageContent';
import { Select } from '@/components/ui/Select';
import { AlertsDialog, DetailsDialog, LedgerDialog, siteAlerts } from './InfoDialogs';
import { LoginScreen } from './LoginScreen';
import { LogoutDialog } from './LogoutDialog';
import { MissedDayNote, PastDayNote } from './PastDayNote';
import { Receiving } from './Receiving';
import { RecordDialog, type FormDialog } from './RecordDialog';
import { Tanks } from './Tanks';
import { ChangeHistoryPage, OrganizationsPage, SitesPage, UsersPage } from './pages/AdminPages';
import { LanguageChoice, SettingsPage } from './pages/SettingsPage';
import { DailyReportPage } from './pages/DailyReportPage';
import { DashboardPage, lastDay } from './pages/DashboardPage';
import { ExpensePage } from './pages/ExpensePage';
import { IncomePage } from './pages/IncomePage';
import { OrderPlanningPage } from './pages/OrderPlanningPage';
import { AccountsPage, CustomersPage, FacilitiesPage, LubricantSalesPage, ProductsPage, RentPage } from './pages/FinancePages';
import { MeterReadingsPage, ShiftHistoryPage, StockPage, TransactionsPage } from './pages/OperationsPages';
import { allDates, type Filters, type PageProps } from './pages/shared';
import { t, type Language } from '@/lib/i18n';

const allSites = 'All Sites';

const navigation: [string, [string, LucideIcon][]][] = [
  ['Overview', [['Dashboard', LayoutDashboard], ['Daily Report', FileText]]],
  ['Operations', [['Tanks', Droplets], ['Nozzle & Meter Readings', Fuel], ['Expense', Wallet], ['Income', HandCoins], ['Stock Reconciliation', Droplets], ['Order Planning', CalendarClock], ['Transactions', ArrowLeftRight], ['Shift History', History]]],
  ['Receiving', receiptPages.map((name): [string, LucideIcon] => [name, Package])],
  ['Products and rent', [['Products & Pricing', Package], ['Lubricant Sales', ShoppingBag], ['NFR Management', Building2], ['NFR Entry', Receipt]]],
  ['Finance', [['Accounts', Wallet], ['Customers', Users]]],
  ['Administration', [['Organizations', Building2], ['User Management', UserRoundCog], ['Site Settings', Settings], ['Change History', ClipboardList]]],
];

type Dialog =
  | { type: 'form'; form: FormDialog }
  | { type: 'view' | 'ledger'; row: Row }
  | { type: 'toggle'; table: string; row: Row }
  | { type: 'alerts' | 'logout' };

/** Screens that show or take entries of the open shift. */
const shiftPages = ['Nozzle & Meter Readings', 'Expense', 'Income', 'Stock Reconciliation', 'Transactions', ...receiptPages, 'Lubricant Sales', 'NFR Entry'];

const freshFilters = (): Filters => ({ search: '', status: 'All statuses', period: allDates, ...presetRange('Last 7 days', today(), '', '') });

export default function PPMSAppView() {
  const { workspace: full, status, stale, start, refresh, enter, enterFirstTime, leave, openOrganization, save, changePassword, theme, appearance, setAppearance, language, ready, setLanguage } = usePPMSViewModel();
  /** The private part of a welcome email's link, kept out of the address bar once read. */
  const [welcome, setWelcome] = useState(() => window.location.hash.match(/^#welcome=(.+)/)?.[1]);
  const [page, setPage] = useState('Dashboard');
  const [chosenSite, setChosenSite] = useState(allSites);
  const [dashboardPeriod, setDashboardPeriod] = useState(lastDay);
  const [filters, setAllFilters] = useState(freshFilters);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState('');
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(toastTimer.current), []);
  useEffect(() => {
    // The link can also be opened in a tab that already shows PPMS.
    const read = () => {
      const link = window.location.hash.match(/^#welcome=(.+)/)?.[1];
      if (!link) return;
      setWelcome(link);
      window.history.replaceState(null, '', window.location.pathname);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);

  const dark = theme === 'dark';
  const themeSwitch = (
    <button className="theme-toggle" onClick={() => setAppearance(dark ? 'light' : 'dark')}>{dark ? <Sun size={17} /> : <Moon size={17} />}<span>{dark ? t('Light mode') : t('Dark mode')}</span></button>
  );

  function go(next: string) {
    setPage(next);
    setAllFilters(freshFilters());
    setMenuOpen(false);
    window.scrollTo(0, 0);
  }
  function startFresh() {
    setChosenSite(allSites);
    setDashboardPeriod(lastDay);
    setDialog(null);
    go('Dashboard');
  }

  async function chooseLanguage(next: Language) {
    try {
      await setLanguage(next);
    } catch {
      notify('That language could not be loaded. Check your internet connection and try again.');
    }
  }

  if (!ready) return <main className="start-screen" aria-busy="true" />;
  if (status === 'loading') return <main className="start-screen" aria-busy="true"><p role="status">{t('Loading your records…')}</p></main>;
  if (status === 'unreachable') {
    return <main className="start-screen"><h1>{t('PPMS could not be reached')}</h1><p>{t('Check your internet connection, then try again.')}</p><button className="button primary" onClick={start}>{t('Try again')}</button></main>;
  }
  const account: Row | undefined = full?.users.find((u: Row) => u.id === full.userId);
  if (welcome || !full || !account) {
    return <LoginScreen key={welcome} theme={theme} themeSwitch={themeSwitch} languageSwitch={<LanguageChoice compact value={language} onChange={chooseLanguage} />} onCancel={() => setWelcome(undefined)}
      onSignIn={async (email, password) => { await enter(email, password); startFresh(); }}
      onChoosePassword={welcome ? async (password) => { await enterFirstTime(welcome, password); setWelcome(undefined); startFresh(); } : undefined} />;
  }

  const user = account;
  const manager = isManager(user), superAdmin = isSuperAdmin(user);
  const activeOrganizations: Row[] = full.organizations.filter((o: Row) => o.status === 'Active');
  const organizationId: string | undefined = full.organizationId;
  // The records on screen belong to one organization. Only the list of sites covers more, for the Super Admin.
  const db: Row = { ...full, activeOrganizationId: organizationId, settings: full.settings.filter((s: Row) => s.organizationId === organizationId) };
  const sites: string[] = db.settings.filter((s: Row) => s.status !== 'Inactive').map((s: Row) => s.site);
  const site: string = manager ? user.site : sites.includes(chosenSite) ? chosenSite : allSites;
  const shiftSite = site === allSites ? sites[0] || '' : site;
  const shift = db.shifts.find((s: Row) => s.site === shiftSite && s.status === 'Open');
  const alerts = siteAlerts(db, site, user), hasAlerts = Object.values(alerts).some((list) => list.length > 0);

  function notify(text: string, time = 4200) {
    clearTimeout(toastTimer.current);
    setToast(t(text));
    toastTimer.current = setTimeout(() => setToast(''), time);
  }
  async function switchOrganization(id: string) {
    try {
      await openOrganization(id);
      setChosenSite(allSites);
      go('Dashboard');
    } catch {
      notify(t('That organization could not be opened. Try again.'));
    }
  }
  async function sendWelcome(id: string, added = '') {
    notify(added + t('Sending the welcome email…'), 60000);
    try {
      await saveEntry('Welcome email', { row: id });
      notify(added + t('Welcome email sent'));
    } catch (problem) {
      notify(added + t((problem as Error).message), 15000);
    }
  }
  function formSaved(kind: string, id: string, isNew: boolean, day?: string) {
    if (kind === 'Organization' && isNew) void switchOrganization(id);
    setDialog(null);
    if (kind === 'User' && isNew) return void sendWelcome(id, t('User added.') + ' ');
    notify(({ 'Delete shift': 'Shift deleted', 'Ask to delete shift': 'Request sent to your admin', 'Decline deletion': 'Request declined', 'Fuel order': 'Order saved' } as Record<string, string>)[kind] || (day ? (kind === 'Close shift' ? t('{0} is closed. Next, open the shift for {1}.', formatDate(day), formatDate(addDays(day, 1))) : t('Saved to {0}', formatDate(day))) : t('Saved')), day ? 7000 : undefined);
  }
  function exportRows(name: string, rows: Row[]) {
    if (!rows.length) return notify(t('There is nothing to export'));
    const url = URL.createObjectURL(new Blob(['\ufeff' + toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `ppms-${name}-${today()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    notify(t('Export downloaded'));
  }

  const range = filters.period === allDates ? { from: '', to: '' } : presetRange(filters.period, today(), filters.from, filters.to);
  const props: PageProps = {
    db, full, account: user, site, sites, shiftSite, shift, filters, exportRows, go, notify, save,
    setFilters: (change) => setAllFilters((current) => ({ ...current, ...change })),
    open: (kind, row, options) => setDialog({ type: 'form', form: { kind, row, site: row?.site || shiftSite, ...options } }),
    view: (row) => setDialog({ type: 'view', row }),
    ledger: (row) => setDialog({ type: 'ledger', row }),
    toggle: (table, row) => setDialog({ type: 'toggle', table, row }),
  };
  const siteTools = { db, site, sites, save, notify };

  function screen() {
    if (!canOpen(user, page)) return <PageHeading title={page} note="Your account cannot open this page." />;
    if (needsShift(user, page) && !shift) {
      return <><PageHeading title={page} /><section className="panel"><div className="panel-head"><p>{t('Open a shift to use this page.')}</p><button className="button primary" onClick={() => props.open('Open shift')}>{t('Open shift')}</button></div></section></>;
    }
    if (receiptPages.includes(page)) return <Receiving key={page + site} kind={page} {...siteTools} />;
    switch (page) {
      case 'Dashboard': return <DashboardPage page={props} period={dashboardPeriod} setPeriod={setDashboardPeriod} range={presetRange(dashboardPeriod, today(), filters.from, filters.to)} openSite={(name, next) => { setChosenSite(name); go(next); }} />;
      case 'Daily Report': return <DailyReportPage key={site + organizationId} page={props} />;
      case 'Tanks': return <Tanks {...siteTools} toggle={(row) => props.toggle('tanks', row)} />;
      case 'Nozzle & Meter Readings': return <MeterReadingsPage page={props} />;
      case 'Expense': return <ExpensePage key={site} page={props} />;
      case 'Income': return <IncomePage key={site} page={props} />;
      case 'Stock Reconciliation': return <StockPage page={props} />;
      case 'Order Planning': return <OrderPlanningPage key={site + organizationId} page={props} />;
      case 'Transactions': return <TransactionsPage page={props} range={range} />;
      case 'Shift History': return <ShiftHistoryPage key={site} page={props} range={range} />;
      case 'Products & Pricing': return <ProductsPage page={props} />;
      case 'Lubricant Sales': return <LubricantSalesPage page={props} range={range} />;
      case 'NFR Management': return <FacilitiesPage page={props} />;
      case 'NFR Entry': return <RentPage page={props} range={range} />;
      case 'Accounts': return <AccountsPage page={props} />;
      case 'Customers': return <CustomersPage key={site} page={props} />;
      case 'Organizations': return <OrganizationsPage page={props} openOrganization={switchOrganization} />;
      case 'User Management': return <UsersPage page={props} />;
      case 'Site Settings': return <SitesPage page={props} />;
      case 'Change History': return <ChangeHistoryPage page={props} />;
      case 'Settings': return <SettingsPage page={props} language={language} setLanguage={chooseLanguage} appearance={appearance} setAppearance={setAppearance} />;
      default: return null;
    }
  }

  const closeDialog = () => setDialog(null);
  const groups = navigation.map(([group, items]) => [group, items.filter(([name]) => canOpen(user, name))] as const).filter(([, items]) => items.length);

  return (
    <div className="app">
      <aside className={'sidebar ' + (menuOpen ? 'show' : '')}>
        <button className="brand" aria-label={t('Go to the dashboard')} onClick={() => go('Dashboard')}><BrandLogo /></button>
        <nav aria-label={t('Main')}>
          {groups.map(([group, items]) => (
            <div className="nav-group" key={group}>
              <div className="nav-label">{t(group)}</div>
              {items.map(([name, Icon]) => (
                <button key={name} className={'nav-item ' + (page === name ? 'active' : '')} aria-current={page === name ? 'page' : undefined} onClick={() => go(name)}><Icon size={17} /><span>{t(name)}</span></button>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button className="profile" aria-current={page === 'Settings' ? 'page' : undefined} title={t('Settings')} onClick={() => go('Settings')}><span className="avatar">{initials(user.name)}</span><div><strong>{user.name}</strong><small>{t(roleName(user.role))}</small></div><Settings size={18} aria-hidden="true" /></button>
          <button className="nav-item menu-signout" onClick={() => { setMenuOpen(false); setDialog({ type: 'logout' }); }}><LogOut size={17} /><span>{t('Log out')}</span></button>
        </div>
      </aside>
      {menuOpen && <div className="mobile-shade" onClick={() => setMenuOpen(false)} />}

      <div className="main">
        <header className="topbar">
          <div className="breadcrumb">
            <button className="icon-button mobile-menu" aria-label={t('Open menu')} onClick={() => setMenuOpen(!menuOpen)}><Menu size={21} /></button>
            <strong>{t(page)}</strong>
          </div>
          <div className="topbar-right">
            {themeSwitch}
            <div className="site-select">
              {superAdmin && <Select aria-label="Organization" icon={Building2} value={organizationId || ''} onChange={switchOrganization} options={activeOrganizations.map((o) => ({ id: o.id, name: o.name }))} />}
              {manager ? <strong><MapPin size={16} aria-hidden="true" />{site}</strong> : <Select aria-label="Site" icon={MapPin} value={site} onChange={setChosenSite} options={[{ id: allSites, name: t('All sites') }, ...sites]} />}
            </div>
            <span className="topbar-divider" />
            <button className="notification-button" aria-label={hasAlerts ? t('Alerts, new') : t('Alerts')} title={t('Alerts')} onClick={() => setDialog({ type: 'alerts' })}><Bell size={18} />{hasAlerts && <i />}</button>
          </div>
        </header>
        <PageContent page={page} site={organizationId + site}>
          {stale && <p className="info-box" role="status">{t('These figures may be out of date, because PPMS could not be reached.')}{' '}<button className="text-button" onClick={() => refresh().catch(() => {})}>{t('Refresh')}</button></p>}
          <div className="print-identity"><BrandLogo />{t('Petrol Pump Management System')}</div>
          {(shiftPages.includes(page) || (manager && page === 'Dashboard')) && (shift ? <PastDayNote db={db} shift={shift} /> : <MissedDayNote db={db} site={shiftSite} />)}
          {screen()}
        </PageContent>
        <footer>
          <span>{t('Copyright © {0} PPMS. All rights reserved.', today().slice(0, 4))}</span>
          <strong>{t('Every litre counted. Every rupee clear.')}</strong>
        </footer>
      </div>

      {dialog?.type === 'form' && <RecordDialog key={dialog.form.kind + (dialog.form.row?.id || '')} dialog={dialog.form} db={db} full={full} account={user} organizationId={organizationId} sites={sites} onSave={save} onPassword={(current, password) => changePassword(user.email, current, password)} onSaved={formSaved} onWelcome={(id) => { closeDialog(); void sendWelcome(id); }} onClose={closeDialog} />}
      {dialog?.type === 'view' && <DetailsDialog db={db} account={user} row={dialog.row} onClose={closeDialog} />}
      {dialog?.type === 'ledger' && <LedgerDialog db={db} row={dialog.row} onClose={closeDialog} />}
      {dialog?.type === 'alerts' && <AlertsDialog db={db} site={site} account={user} go={(next) => { closeDialog(); go(next); }} onClose={closeDialog} />}
      {dialog?.type === 'logout' && <LogoutDialog onCancel={closeDialog} onConfirm={async () => { await leave(); startFresh(); }} />}
      {dialog?.type === 'toggle' && <ToggleDialog table={dialog.table} row={dialog.row} onClose={closeDialog} onConfirm={async () => {
        await save('Status', { table: dialog.table, row: dialog.row.id, active: dialog.row.status === 'Inactive' });
        closeDialog();
        notify(dialog.row.status === 'Inactive' ? t('Enabled') : t('Disabled'));
      }} />}
      <div aria-live="polite" className={'toast ' + (toast ? 'visible' : '')}><Check size={17} />{toast}</div>
    </div>
  );
}

function BrandLogo() {
  return <span className="ppms-signature"><img className="logo-light" src="/brand/PPMS-petrol.svg" alt="PPMS" /><img className="logo-dark" src="/brand/PPMS-mint.svg" alt="PPMS" /><img className="logo-print" src="/brand/PPMS-black.svg" alt="PPMS" /></span>;
}

function ToggleDialog({ table, row, onClose, onConfirm }: { table: string; row: Row; onClose: () => void; onConfirm: () => Promise<void> }) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const enable = row.status === 'Inactive';
  const effect = enable ? 'It can be used again straight away.'
    : table === 'users' ? 'They will not be able to sign in. Their past work stays in the records.'
      : table === 'organizations' ? 'Nobody in this organization will be able to sign in. Its records are kept.'
        : 'It can no longer be used for new entries. Past records are kept.';
  async function confirm() {
    setSaving(true);
    try {
      await onConfirm();
    } catch (problem) {
      setError((problem as Error).message);
      setSaving(false);
    }
  }
  return (
    <Drawer variant="dialog" title={t(enable ? 'Enable {0}?' : 'Disable {0}?', row.name)} onClose={onClose}>
      <div className="drawer-body"><p>{t(effect)}</p><FormError>{error}</FormError></div>
      <div className="drawer-footer"><button className="button" onClick={onClose}>{t('Cancel')}</button><button className="button primary" disabled={saving} onClick={confirm}>{enable ? t('Enable') : t('Disable')}</button></div>
    </Drawer>
  );
}
