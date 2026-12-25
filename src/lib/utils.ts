/** Stations run on Pakistan time, whatever the computer's own time zone is. */
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });

export const newId = (prefix: string) => prefix + '-' + crypto.randomUUID().slice(0, 12);

export function initials(name = '') {
  return name.trim().split(/\s+/).map((word) => word[0]).slice(0, 2).join('').toUpperCase() || '?';
}

/** '2026-12-21' becomes '21 Dec 2026'. */
export function formatDate(date?: string) {
  if (!date) return '—';
  const day = new Date(date.slice(0, 10) + 'T12:00');
  return Number.isNaN(day.getTime()) ? date : day.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

/** The time of day at the station, such as '07:05'. */
export const formatTime = (at?: string) => (at ? new Date(at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit' }) : '—');

/** The day and time at the station, such as '26 Dec 2026, 07:05'. */
export const formatMoment = (at?: string | Date) => (at ? new Date(at).toLocaleString('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

export function addDays(date: string, days: number) {
  const day = new Date(date + 'T12:00:00Z');
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

export function formatRange(from: string, to: string) {
  if (!from || !to) return 'No closed shift yet';
  return from === to ? formatDate(from) : formatDate(from) + ' – ' + formatDate(to);
}

export const plural = (count: number, word: string) => count + ' ' + word + (count === 1 ? '' : 's');

/** Text that starts with = + - or @ runs as a formula in Excel, so it is exported as plain text. */
function csvCell(value: unknown) {
  const text = String(value ?? '');
  const safe = typeof value === 'string' && /^[=+\-@\t\r]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function toCsv(rows: Record<string, unknown>[]) {
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row).filter((key) => typeof row[key] !== 'object')))];
  return [keys, ...rows.map((row) => keys.map((key) => row[key]))].map((line) => line.map(csvCell).join(',')).join('\n');
}
