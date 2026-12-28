import { CalendarDays, Download, Eye, Info, Pencil, Plus, Power, Search } from 'lucide-react';
import { number, type Row } from '@/lib/api/model';
import { canUse } from '@/lib/api/permissions';
import type { FormDialog } from '../RecordDialog';
import { Badge } from '@/components/ui/Display';
import { Select } from '@/components/ui/Select';
import { choices, signed, t } from '@/lib/i18n';

export type Filters = { search: string; status: string; period: string; from: string; to: string };

/** What every screen gets: the records this account may see, the chosen site, and the actions it can start. */
export type PageProps = {
  db: Row;
  full: Row;
  account: Row;
  /** 'All Sites' or one site's name. */
  site: string;
  sites: string[];
  /** The site used for shift work. The first one when all sites are shown. */
  shiftSite: string;
  shift?: Row;
  filters: Filters;
  setFilters: (change: Partial<Filters>) => void;
  open: (kind: string, row?: Row, options?: Partial<FormDialog>) => void;
  view: (row: Row) => void;
  ledger: (row: Row) => void;
  toggle: (table: string, row: Row) => void;
  exportRows: (name: string, rows: Row[]) => void;
  go: (page: string) => void;
  notify: (text: string, time?: number) => void;
  save: (kind: string, entry: Row) => Promise<string>;
};

export const allDates = 'All dates';
const periods = [allDates, 'Today', 'Yesterday', 'Last 7 days', 'Last 30 days', 'This month', 'Custom range'];

export const nameOf = (rows: Row[], id: string) => rows.find((r) => r.id === id)?.name || '—';
export const total = (rows: Row[], value: (r: Row) => number) => rows.reduce((n, r) => n + value(r), 0);

/** Record ids are never shown, so a search must not find them. */
const isId = (value: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);

/** Applies the site, search, status and date choices above a table. Voided rows only show when asked for. */
export function listed({ site, filters }: PageProps, rows: Row[], range?: { from: string; to: string }) {
  const search = filters.search.trim().toLowerCase();
  return rows.filter((r) => {
    if (site !== 'All Sites' && r.site && r.site !== site) return false;
    if (filters.status === 'All statuses' ? r.status === 'Void' : r.status !== filters.status) return false;
    if (range && r.date && ((range.from && r.date < range.from) || (range.to && r.date > range.to))) return false;
    return !search || Object.values(r).some((value) => typeof value !== 'object' && !isId(String(value)) && (String(value).toLowerCase().includes(search) || t(String(value)).toLowerCase().includes(search)));
  });
}

export function FilterBar({ filters, setFilters, statuses = [], dates = false }: Pick<PageProps, 'filters' | 'setFilters'> & { statuses?: string[]; dates?: boolean }) {
  return (
    <div className="filterbar">
      <label className="search-box"><Search size={16} /><input aria-label={t('Search')} placeholder={t('Search')} value={filters.search} onChange={(e) => setFilters({ search: e.target.value })} /></label>
      <div className="filter-right">
        {!!statuses.length && <Select aria-label="Status" value={filters.status} onChange={(name) => setFilters({ status: name })} options={choices(['All statuses', ...statuses])} />}
        {dates && <>
          <Select aria-label="Dates" icon={CalendarDays} value={filters.period} onChange={(period) => setFilters({ period })} options={choices(periods)} />
          {filters.period === 'Custom range' && <DateInputs filters={filters} setFilters={setFilters} />}
        </>}
      </div>
    </div>
  );
}

export function DateInputs({ filters, setFilters }: Pick<PageProps, 'filters' | 'setFilters'>) {
  return <div className="date-range">
    <input aria-label={t('Start date')} type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => setFilters({ from: e.target.value })} />
    <span>{t('to')}</span>
    <input aria-label={t('End date')} type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => setFilters({ to: e.target.value })} />
  </div>;
}

export function ExportButton({ onClick }: { onClick: () => void }) {
  return <button className="button" onClick={onClick}><Download size={16} />{t('Export')}</button>;
}

/** Shown only to roles that may use the form. */
export function AddButton({ page, kind, label, row }: { page: PageProps; kind: string; label: string; row?: Row }) {
  return canUse(page.account, kind) ? <button className="button primary" onClick={() => page.open(kind, row)}><Plus size={17} />{t(label)}</button> : null;
}

/** View, edit and enable/disable buttons for a table row. */
export function RowActions({ page, row, kind, table, canDisable, children }: { page: PageProps; row: Row; kind: string; table: string; canDisable?: boolean; children?: React.ReactNode }) {
  const editable = canUse(page.account, kind), inactive = row.status === 'Inactive', name = row.name || t('record');
  return (
    <div className="row-actions">
      {children}
      <button title={t('View')} aria-label={t('View {0}', name)} onClick={() => page.view(row)}><Eye size={16} /></button>
      {editable && <button title={t('Edit')} aria-label={t('Edit {0}', name)} onClick={() => page.open(kind, row)}><Pencil size={15} /></button>}
      {(canDisable ?? editable) && <button title={inactive ? t('Enable') : t('Disable')} aria-label={t(inactive ? 'Enable {0}' : 'Disable {0}', name)} onClick={() => page.toggle(table, row)}><Power size={15} /></button>}
    </div>
  );
}

export function TwoLines({ main, small }: { main: React.ReactNode; small?: React.ReactNode }) {
  return <><strong>{main}</strong>{small && <small className="block muted">{small}</small>}</>;
}
/** Dip against expected stock: green for a gain, red for a loss. The banner in the form is plain information, because a small difference is not a mistake. */
export function GainLoss({ litres, banner }: { litres: number; banner?: boolean }) {
  // Litres have three decimals. Rounding there removes the tiny errors computers make when subtracting.
  const value = Math.round(litres * 1000) / 1000 || 0;
  const tone = value > 0 ? 'gain' : value < 0 ? 'loss' : 'even';
  if (banner) return <p role="status" className="dip-result"><Info size={17} aria-hidden="true" /><span>{value > 0 ? t('Gain of') + ' ' : value < 0 ? t('Loss of') + ' ' : t('No gain or loss')}{value ? <strong>{t('{0} L', number(Math.abs(value)))}</strong> : null}</span></p>;
  return <strong className={'gain-loss ' + tone}>{t('{0} L', signed((value > 0 ? '+' : '') + number(value)))}</strong>;
}
export const status = (row: Row) => <Badge>{row.status || 'Active'}</Badge>;
