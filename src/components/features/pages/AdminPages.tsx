import { useEffect, useState } from 'react';
import { Building2, Check, Eye, KeyRound, MapPin, Pencil, Power, Settings } from 'lucide-react';
import { describeChange, loadHistory } from '@/lib/api/backend';
import type { Row } from '@/lib/api/model';
import { canManageUser, canUse, isSuperAdmin, roleName } from '@/lib/api/permissions';
import { initials } from '@/lib/utils';
import { Badge, DataTable, Details, PageHeading } from '@/components/ui/Display';
import { AddButton, ExportButton, FilterBar, listed, nameOf, RowActions, status, TwoLines, type PageProps } from './shared';
import { inEnglish, ltr, t } from '@/lib/i18n';

const enabled = ['Active', 'Inactive'];

export function OrganizationsPage({ page, openOrganization }: { page: PageProps; openOrganization: (id: string) => void }) {
  const { full } = page;
  const organizations = listed(page, full.organizations);
  const count = (table: string, id: string) => full[table].filter((r: Row) => r.organizationId === id).length;
  return <>
    <PageHeading title="Organizations">
      <ExportButton onClick={() => page.exportRows('organizations', organizations)} />
      <AddButton page={page} kind="Organization" label="Add organization" />
    </PageHeading>
    <section className="panel">
      <FilterBar {...page} statuses={enabled} />
      <DataTable headers={['Organization', 'Sites', 'Users', 'Status', 'Actions']} empty="No organizations match."
        rows={organizations.map((o) => ({ key: o.id, cells: [<strong key="n">{o.name}</strong>, count('settings', o.id), count('users', o.id), status(o),
          <div key="a" className="row-actions">
            <button title={t('View')} aria-label={t('View {0}', o.name)} onClick={() => page.view({ ...o, sites: full.settings.filter((s: Row) => s.organizationId === o.id).map((s: Row) => s.name).join(', ') || t('None'), users: count('users', o.id) })}><Eye size={16} /></button>
            <button title={t('Edit')} aria-label={t('Edit {0}', o.name)} onClick={() => page.open('Organization', o)}><Pencil size={15} /></button>
            <button title={o.status === 'Active' ? t('Disable') : t('Enable')} aria-label={t(o.status === 'Active' ? 'Disable {0}' : 'Enable {0}', o.name)} onClick={() => page.toggle('organizations', o)}><Power size={15} /></button>
            {o.id === page.db.activeOrganizationId ? <span className="open-now"><Check size={16} />{t('Open now')}</span>
              : <button className="button" disabled={o.status !== 'Active'} onClick={() => openOrganization(o.id)}>{t('Switch to this')}</button>}
          </div>] }))} />
    </section>
  </>;
}

export function UsersPage({ page }: { page: PageProps }) {
  const { db, full, account } = page;
  // Search and export use the role's name on screen. The forms need the stored one.
  const shown = listed({ ...page, site: 'All Sites' }, db.users.filter((u: Row) => u.role !== 'SuperAdmin').map((u: Row) => ({ ...u, role: roleName(u.role) })));
  const users: Row[] = shown.map((s) => db.users.find((u: Row) => u.id === s.id));
  const superAdmin = isSuperAdmin(account);
  return <>
    <PageHeading title="User Management" note={superAdmin ? undefined : t('You can set a new password for your managers, or disable them. The Super Admin adds and edits accounts.')}>
      <ExportButton onClick={() => page.exportRows('users', shown)} />
      <AddButton page={page} kind="User" label="Add user" row={{ organizationId: page.db.activeOrganizationId }} />
    </PageHeading>
    <section className="panel">
      <FilterBar {...page} statuses={enabled} />
      <DataTable headers={['User', 'Role', 'Organization', 'Site', 'Phone', 'Status', 'Actions']} empty="No users yet."
        rows={users.map((u) => ({ key: u.id, cells: [
          <div key="u" className="station-cell"><span className="avatar">{initials(u.name)}</span><div><TwoLines main={u.name} small={ltr(u.email)} /></div></div>,
          t(roleName(u.role)), nameOf(full.organizations, u.organizationId), u.site || t('All sites'), ltr(u.phone) || '—', <span key="s">{status(u)}</span>,
          <RowActions key="a" page={page} row={u} kind="User" table="users" canDisable={canManageUser(account, u)}>
            {canManageUser(account, u) && <button title={t('Set new password')} aria-label={t('Set new password for {0}', u.name)} onClick={() => page.open('Reset password', u)}><KeyRound size={15} /></button>}
          </RowActions>,
        ] }))} />
    </section>
  </>;
}

export function SitesPage({ page }: { page: PageProps }) {
  const { db, site } = page;
  const sites: Row[] = db.settings.filter((s: Row) => site === 'All Sites' || s.site === site);
  const managers = (name: string) => db.users.filter((u: Row) => u.role === 'Operation Manager' && u.site === name && u.status === 'Active').map((u: Row) => u.name).join(', ');
  return <>
    <PageHeading title="Site Settings" note={canUse(page.account, 'Site') ? undefined : t('Only the Super Admin can add or change sites.')}>
      <ExportButton onClick={() => page.exportRows('sites', sites)} />
      <AddButton page={page} kind="Site" label="Add site" />
    </PageHeading>
    {!sites.length && <section className="panel"><p className="empty">{t('This organization has no sites yet.')}</p></section>}
    <div className="tank-grid">{sites.map((s) => (
      <section key={s.id || s.site} className="panel site-card">
        <span className="large-icon"><Building2 size={26} /></span>
        <h2>{s.name}</h2>
        <p><MapPin size={14} />{s.address || t('No address added')}</p>
        <Details items={[['Site Manager', managers(s.site) || t('Not assigned')], ['Shift opens', s.start || '07:00'], ['Status', <Badge key="s">{s.status}</Badge>]]} />
        {canUse(page.account, 'Site') && <button className="button full" onClick={() => page.open('Site', s)}><Settings size={16} />{t('Edit site')}</button>}
      </section>
    ))}</div>
  </>;
}

export function ChangeHistoryPage({ page }: { page: PageProps }) {
  const { full, account } = page;
  const superAdmin = isSuperAdmin(account);
  const [history, setHistory] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    loadHistory().then(setHistory, (problem) => { console.error(problem); setFailed(true); });
  }, [full]);
  const entries = listed({ ...page, site: 'All Sites', filters: { ...page.filters, status: 'All statuses' } }, history || []);
  const shown = entries.slice(0, 200);
  return <>
    <PageHeading title="Change History" note={superAdmin ? t('The latest 1,000 changes, in all organizations.') : t('The latest 1,000 changes in your organization.')}>
      <ExportButton onClick={() => page.exportRows('change-history', entries.map(({ change, ...entry }) => ({ ...entry, action: inEnglish(() => describeChange(change)) })))} />
    </PageHeading>
    <section className="panel">
      <FilterBar {...page} />
      <DataTable headers={['When', 'Who', 'Change', ...(superAdmin ? ['Organization'] : [])]} empty={failed ? t('The history could not be loaded. Open this page again to retry.') : history ? t('No changes match.') : t('Loading…')}
        rows={shown.map((entry, i) => ({ key: `${entry.id}-${i}`, cells: [entry.at, entry.by || '—', entry.action, ...(superAdmin ? [nameOf(full.organizations, entry.organizationId)] : [])] }))} />
    </section>
    {entries.length > shown.length && <p className="helper">{t('Showing the latest 200 of {0}. Search or export to see the rest.', entries.length)}</p>}
  </>;
}
