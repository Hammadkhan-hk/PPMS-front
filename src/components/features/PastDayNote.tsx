import { CalendarClock } from 'lucide-react';
import type { Row } from '@/lib/api/model';
import { closedLate, nextShiftDate, shiftDue } from '@/lib/api/operations';
import { formatDate, formatMoment, today } from '@/lib/utils';

/** Says which day entries go to when the open shift is not for today. */
export function PastDayNote({ db, shift }: { db: Row; shift?: Row }) {
  if (shift?.status !== 'Open' || shift.date === today()) return null;
  return <div className="info-box past-day" role="status"><CalendarClock size={20} /><p>
    <strong>This shift is for {formatDate(shift.date)}.</strong> Everything you enter is saved to that day, not to today, {formatDate(today())}.
    {closedLate(db, shift) && <> Use the meter readings, dips and price from when it should have closed: {formatMoment(shiftDue(db, shift))}.</>}
  </p></div>;
}

/** Says which day was missed when no shift is open. */
export function MissedDayNote({ db, site }: { db: Row; site: string }) {
  const next = nextShiftDate(db, site);
  if (!next || next === today()) return null;
  return <div className="info-box past-day" role="status"><CalendarClock size={20} /><p><strong>{formatDate(next)} has no shift yet at {site}.</strong> Open and close that day first, then carry on to today.</p></div>;
}
