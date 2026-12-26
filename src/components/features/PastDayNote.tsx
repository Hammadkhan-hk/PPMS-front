import { CalendarClock } from 'lucide-react';
import type { Row } from '@/lib/api/model';
import { closedLate, nextShiftDate, shiftDue } from '@/lib/api/operations';
import { formatDate, formatMoment, today } from '@/lib/utils';
import { t } from '@/lib/i18n';

/** Says which day entries go to when the open shift is not for today. */
export function PastDayNote({ db, shift }: { db: Row; shift?: Row }) {
  if (shift?.status !== 'Open' || shift.date === today()) return null;
  return <div className="info-box past-day" role="status"><CalendarClock size={20} /><p>
    <strong>{t('This shift is for {0}.', formatDate(shift.date))}</strong>{' '}{t('Everything you enter is saved to that day, not to today, {0}.', formatDate(today()))}{closedLate(db, shift) && <> {t('Use the meter readings, dips and price from when it should have closed: {0}.', formatMoment(shiftDue(db, shift)))}</>}
  </p></div>;
}

/** Says which day was missed when no shift is open. */
export function MissedDayNote({ db, site }: { db: Row; site: string }) {
  const next = nextShiftDate(db, site);
  if (!next || next === today()) return null;
  return <div className="info-box past-day" role="status"><CalendarClock size={20} /><p><strong>{t('{0} has no shift yet at {1}.', formatDate(next), site)}</strong>{' '}{t('Open and close that day first, then carry on to today.')}</p></div>;
}
