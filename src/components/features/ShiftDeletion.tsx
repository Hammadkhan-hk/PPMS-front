import { Trash2 } from 'lucide-react';
import type { Row } from '@/lib/api/model';
import { isManager, isSuperAdmin } from '@/lib/api/permissions';
import { formatDate } from '@/lib/utils';
import { Badge } from '@/components/ui/Display';
import type { PageProps } from './pages/shared';

const waitingFor = (db: Row, shift: Row): Row | undefined => db.deleteRequests.find((r: Row) => r.shift === shift.id && r.status === 'Waiting');

/** Admins delete the last shift a site opened. Managers can only ask. Older shifts show nothing, also after the last one is deleted. */
export function DeleteShiftButton({ page, shift, small }: { page: PageProps; shift: Row; small?: boolean }) {
  const { db, account, open } = page, manager = isManager(account);
  if (!shift.latest) return null;
  if (manager && waitingFor(db, shift)) return <span className="muted">Asked to delete</span>;
  return <button className={small ? 'text-button danger-text' : 'button danger-text'} onClick={() => open(manager ? 'Ask to delete shift' : 'Delete shift', shift)}><Trash2 size={small ? 14 : 16} />{manager ? 'Ask to delete' : 'Delete shift'}</button>;
}

/** Requests waiting for an admin, or a manager's own requests with their answers. The Super Admin sees them in Shift History only. */
export function DeleteRequests({ page, dashboard }: { page: PageProps; dashboard?: boolean }) {
  const { db, account, site, open } = page, manager = isManager(account);
  const all: Row[] = db.deleteRequests.filter((r: Row) => (site === 'All Sites' || r.site === site) && (manager || r.status === 'Waiting'));
  const requests = dashboard && manager ? all.slice(0, 1) : all;
  if (!requests.length || (dashboard && isSuperAdmin(account))) return null;
  return (
    <section className="panel delete-requests" aria-label="Requests to delete a shift">
      <div className="panel-head"><h2>{manager ? 'Your requests to delete a shift' : 'Requests to delete a shift'}</h2></div>
      {requests.map((r) => {
        const shift: Row | undefined = db.shifts.find((s: Row) => s.id === r.shift), latest = !!shift?.latest;
        return <div className="delete-request" key={r.id}>
          <div>
            <strong>Shift for {formatDate(r.date)}, {r.site}</strong>
            <p>{manager ? '' : `Asked by ${r.by || 'the manager'}. `}{r.reason ? `Reason: ${r.reason}` : 'No reason given.'}</p>
            {r.status !== 'Waiting' && <p>{r.status === 'Approved' ? 'Deleted' : 'Declined'} by {r.decidedBy || 'your admin'}.{r.answer && ` ${r.answer}`}</p>}
            {!manager && !latest && <p className="helper">A newer shift has been opened since, so this one can no longer be deleted.</p>}
          </div>
          {manager ? <Badge>{r.status === 'Approved' ? 'Deleted' : r.status}</Badge> : <div className="heading-actions">
            <button className="button" onClick={() => open('Decline deletion', r)}>Decline</button>
            <button className="button danger-text" disabled={!latest} onClick={() => open('Delete shift', shift)}><Trash2 size={16} />Delete shift</button>
          </div>}
        </div>;
      })}
    </section>
  );
}
