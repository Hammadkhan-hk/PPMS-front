import type { Row } from './model';

export function presetRange(period: string, today: string, from: string, to: string) {
  if (period === 'Custom range') return { from, to };
  const day = new Date(today + 'T12:00:00Z');
  const daysBack = ({ Yesterday: 1, 'Last 7 days': 6, 'Last 30 days': 29 } as Record<string, number>)[period] || 0;
  day.setUTCDate(day.getUTCDate() - daysBack);
  const start = period === 'This month' ? today.slice(0, 8) + '01' : day.toISOString().slice(0, 10);
  return { from: start, to: period === 'Yesterday' ? start : today };
}

export const businessDate = (db: Row, r: Row): string =>
  db.shifts.find((s: Row) => s.id === (r.shift || r.id))?.date || r.businessDate || r.date || '';

export function inReportRange(db: Row, r: Row, site: string, from: string, to: string, ids?: Set<string>) {
  const date = businessDate(db, r);
  return !!from && !!to && from <= to && r.status !== 'Void' && (site === 'All Sites' || r.site === site)
    && (!ids || ids.has(r.shift || r.id)) && date >= from && date <= to;
}
