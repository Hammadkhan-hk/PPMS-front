import { Trash2 } from 'lucide-react';
import type { Row } from '@/lib/api/model';
import { isManager, isSuperAdmin } from '@/lib/api/permissions';
import { formatDate } from '@/lib/utils';
import { Badge } from '@/components/ui/Display';
import type { PageProps } from './pages/shared';
import { t } from '@/lib/i18n';

const waitingFor = (db: Row, shift: Row): Row | undefined => db.deleteRequests.find((r: Row) => r.shift === shift.id && r.status === 'Waiting');

/** Admins delete the last shift a site opened. Managers can only ask. Older shifts show nothing, also after the last one is deleted. */
export function DeleteShiftButton({ page, shift, small }: { page: PageProps; shift: Row; small?: boolean }) {
  const { db, account, open } = page, manager = isManager(account);
  if (!shift.latest) return null;
  if (manager && waitingFor(db, shift)) return <span className="muted">{t('Asked to delete')}</span>;
  return <button className={small ? 'text-button danger-text' : 'button danger-text'} onClick={() => open(manager ? 'Ask to delete shift' : 'Delete shift', shift)}><Trash2 size={small ? 14 : 16} />{manager ? t('Ask to delete') : t('Delete shift')}</button>;
}

/** Requests waiting for an admin, or a manager's own requests with their answers. The Super Admin sees them in Shift History only. */
export function DeleteRequests({ page, dashboard }: { page: PageProps; dashboard?: boolean }) {
  const { db, account, site, open } = page, manager = isManager(account);
  const all: Row[] = db.deleteRequests.filter((r: Row) => (site === 'All Sites' || r.site === site) && (manager || r.status === 'Waiting'));
  const requests = dashboard && manager ? all.slice(0, 1) : all;
  if (!requests.length || (dashboard && isSuperAdmin(account))) return null;
  return (
    <section className="panel delete-requests" aria-label={t('Requests to delete a shift')}>
      <div className="panel-head"><h2>{manager ? t('Your requests to delete a shift') : t('Requests to delete a shift')}</h2></div>
      {requests.map((r) => {
        const shift: Row | undefined = db.shifts.find((s: Row) => s.id === r.shift), latest = !!shift?.latest;
        return <div className="delete-request" key={r.id}>
          <div>
            <strong>{t('Shift for {0}, {1}', formatDate(r.date), r.site)}</strong>
            <p>{manager ? '' : t('Asked by {0}.', r.by || t('the manager')) + ' '}{r.reason ? t('Reason: {0}', r.reason) : t('No reason given.')}</p>
            {r.status !== 'Waiting' && <p>{t('{0} by {1}.{2}', r.status === 'Approved' ? t('Deleted') : t('Declined'), r.decidedBy || t('your admin'), r.answer && ` ${r.answer}`)}</p>}
            {!manager && !latest && <p className="helper">{t('A newer shift has been opened since, so this one can no longer be deleted.')}</p>}
          </div>
          {manager ? <Badge>{r.status === 'Approved' ? 'Deleted' : r.status}</Badge> : <div className="heading-actions">
            <button className="button" onClick={() => open('Decline deletion', r)}>{t('Decline')}</button>
            <button className="button danger-text" disabled={!latest} onClick={() => open('Delete shift', shift)}><Trash2 size={16} />{t('Delete shift')}</button>
          </div>}
        </div>;
      })}
    </section>
  );
}
