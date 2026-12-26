import { Search, TriangleAlert, type LucideIcon } from 'lucide-react';
import { t } from '@/lib/i18n';

const greenStatuses = new Set(['Open', 'Active', 'Paid', 'Posted', 'Occupied', 'Done']);
const redStatuses = new Set(['Void', 'Overdue', 'Inactive', 'Deleted']);
/** Finished and in order, so nothing to look into. */
const quietStatuses = new Set(['Closed']);

export function Badge({ children }: { children: string }) {
  const tone = greenStatuses.has(children) ? 'green' : redStatuses.has(children) ? 'red' : quietStatuses.has(children) ? 'quiet' : 'amber';
  return <span className={'badge ' + tone}><i />{t(children)}</span>;
}

type TableProps = {
  headers: string[];
  rows: { key: string; cells: React.ReactNode[] }[];
  footer?: React.ReactNode[];
  empty?: string;
};
export function DataTable({ headers, rows, footer, empty = 'No records found.' }: TableProps) {
  return (
    <div className="table-scroll">
      <table>
        <thead><tr>{headers.map((header) => <th key={header}>{t(header)}</th>)}</tr></thead>
        <tbody>
          {rows.map((row) => <tr key={row.key}>{row.cells.map((cell, i) => <td key={headers[i]}>{cell}</td>)}</tr>)}
          {!rows.length && <tr><td colSpan={headers.length}><div className="empty"><Search size={24} /><p>{t(empty)}</p></div></td></tr>}
        </tbody>
        {footer && <tfoot><tr>{footer.map((cell, i) => <td key={headers[i]}>{cell}</td>)}</tr></tfoot>}
      </table>
    </div>
  );
}

export type Stat = { label: string; value: React.ReactNode; icon: LucideIcon; note?: string };
export function Stats({ items }: { items: Stat[] }) {
  return (
    <div className="stats">
      {items.map(({ label, value, icon: Icon, note }) => (
        <div className="stat" key={label}>
          <div className="stat-label">{t(label)}<Icon size={17} /></div>
          <div className="stat-value">{value}</div>
          {note && <div className="stat-note">{t(note)}</div>}
        </div>
      ))}
    </div>
  );
}

export function PageHeading({ title, note, children }: { title: string; note?: string; children?: React.ReactNode }) {
  return (
    <div className="page-heading">
      <div><h1>{t(title)}</h1>{note && <p>{t(note)}</p>}</div>
      {children && <div className="heading-actions">{children}</div>}
    </div>
  );
}

export function FormError({ children }: { children?: string }) {
  return children ? <p role="alert" className="form-error"><TriangleAlert size={17} />{t(children)}</p> : null;
}

/** Label and value pairs. */
export function Details({ items }: { items: [string, React.ReactNode][] }) {
  return <dl>{items.map(([label, value]) => <div key={label}><dt>{t(label)}</dt><dd>{value}</dd></div>)}</dl>;
}
