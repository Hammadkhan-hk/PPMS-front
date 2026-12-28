import type { Row } from './model';

export function presetRange(period: string, today: string, from: string, to: string) {
  if (period === 'Custom range') return { from, to };
  const day = new Date(today + 'T12:00:00Z');
  const daysBack = ({ Yesterday: 1, 'Last 7 days': 6, 'Last 30 days': 29 } as Record<string, number>)[period] || 0;
  day.setUTCDate(day.getUTCDate() - daysBack);
  const start = period === 'This month' ? today.slice(0, 8) + '01' : day.toISOString().slice(0, 10);
  return { from: start, to: period === 'Yesterday' ? start : today };
}

const shiftDay = (db: Row, id: string): string | undefined => db.shifts.find((s: Row) => s.id === id)?.date;
/** The day an entry counts for: its shift's day or, for a customer payment, the day the money came in. */
export const businessDate = (db: Row, r: Row): string => r.receivedOn || shiftDay(db, r.shift || r.id) || r.businessDate || r.date || '';
/** The shift an entry counts for. A payment dated to another day than the shift it was typed in belongs to the last shift of that day, if there is one. */
export function countingShift(db: Row, r: Row): string | undefined {
  const own = r.shift || r.id;
  if (!r.receivedOn || shiftDay(db, own) === r.receivedOn) return own;
  // Shifts arrive newest first.
  return db.shifts.find((s: Row) => s.site === r.site && s.date === r.receivedOn)?.id;
}

export function inReportRange(db: Row, r: Row, site: string, from: string, to: string, ids?: Set<string>) {
  const date = businessDate(db, r);
  return !!from && !!to && from <= to && r.status !== 'Void' && (site === 'All Sites' || r.site === site)
    && (!ids || ids.has(countingShift(db, r)!)) && date >= from && date <= to;
}
