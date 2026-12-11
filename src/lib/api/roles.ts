import type { Row } from './model';

export const defaultOrganizationId = 'ORG-HASCOL10';
export const superAdminEmail = 'superadmin@ppms.com';

const organizationCollections = [
  'settings',
  'products',
  'tanks',
  'nozzles',
  'shifts',
  'meters',
  'transactions',
  'sales',
  'facilities',
  'nfr',
  'customers',
  'accounts',
  'receipts',
  'audit',
  'priceHistory',
];

function normalizedSite(site: unknown) {
  return String(site || '').trim().toLowerCase();
}

export function migrateOrganizations(workspace: Row): Row {
  const organizations: Row[] = Array.isArray(workspace.organizations) && workspace.organizations.length
    ? workspace.organizations
    : [{ id: defaultOrganizationId, name: 'Hascol 10', status: 'Active' }];
  const defaultOrganization = organizations.find((organization) => organization.id === defaultOrganizationId) || organizations[0];
  const settings = (workspace.settings || []).map((setting: Row) => ({
    ...setting,
    organizationId: setting.organizationId || defaultOrganization.id,
  }));
  const organizationBySite = new Map<string, string>();

  settings.forEach((setting: Row) => {
    const site = normalizedSite(setting.site || setting.name);
    if (site) organizationBySite.set(site, setting.organizationId);
  });

  const profile = {
    ...workspace.profile,
    // If profile has SuperAdmin ID but isn't SuperAdmin role, give it a different ID to avoid conflict
    id: (workspace.profile?.id === 'U-SUPERADMIN' && workspace.profile?.role !== 'SuperAdmin') 
      ? 'U-ADMIN' 
      : (workspace.profile?.id || 'U-ADMIN'),
    role: workspace.profile?.role === 'SuperAdmin' ? 'SuperAdmin' : 'Portal Admin',
    organizationId: workspace.profile?.role === 'SuperAdmin' ? null : (workspace.profile?.organizationId || defaultOrganization.id),
  };
  const users: Row[] = (workspace.users || []).map((user: Row) => {
    const role = user.role || 'Operation Manager';
    // SuperAdmin should never have an organizationId
    if (role === 'SuperAdmin') {
      return { ...user, role: 'SuperAdmin', organizationId: null };
    }
    const organizationId = user.organizationId !== undefined
      ? user.organizationId
      : organizationBySite.get(normalizedSite(user.site)) || (organizations.length === 1 ? defaultOrganization.id : undefined);
    return { ...user, role, organizationId };
  });

  // First check if profile ID already exists in users (idempotency check)
  const profileIdIndex = users.findIndex((user) => user.id === profile.id);
  
  if (profileIdIndex >= 0) {
    // Profile with this ID already exists - update in place
    const existingUser = users[profileIdIndex];
    users[profileIdIndex] = {
      ...profile,
      ...existingUser,
      id: profile.id,
      role: existingUser.role || profile.role,
      organizationId: existingUser.role === 'SuperAdmin' ? null : (existingUser.organizationId || profile.organizationId),
    };
  } else {
    // Profile ID not found - check by email for SuperAdmin case
    const profileEmailIndex = users.findIndex((user) => user.email?.toLowerCase() === profile.email?.toLowerCase());
    
    if (profileEmailIndex >= 0) {
      const existingUser = users[profileEmailIndex];
      // If SuperAdmin exists with same email but profile is Portal Admin with different ID, add Portal Admin
      if (existingUser.role === 'SuperAdmin' && profile.role !== 'SuperAdmin') {
        users.push({ ...profile, status: profile.status || 'Active' });
      } else if (existingUser.role === 'SuperAdmin' && profile.role === 'SuperAdmin') {
        // Both are SuperAdmin - merge, preserving SuperAdmin role and ID
        users[profileEmailIndex] = {
          ...profile,
          ...existingUser,
          id: existingUser.id,
          role: 'SuperAdmin',
          organizationId: null,
        };
      }
      // else: email match but not SuperAdmin case - profile ID was already checked above, so this is a different user
    } else if (profile.role !== 'SuperAdmin') {
      // No match by ID or email, and not SuperAdmin - add profile
      users.push({ ...profile, status: profile.status || 'Active' });
    }
    // else: profile is SuperAdmin but not found - will be added by SuperAdmin check below
  }

  // Add SuperAdmin if none exists
  if (!users.some((user) => user.role === 'SuperAdmin')) {
    users.unshift({
      id: 'U-SUPERADMIN',
      name: 'PPMS SuperAdmin',
      email: superAdminEmail,
      phone: '',
      role: 'SuperAdmin',
      organizationId: null,
      status: 'Active',
    });
  }

  const productOrganizations = new Map<string, string>();
  (workspace.products || []).forEach((product: Row) => {
    const organizationId = product.organizationId || (organizations.length === 1 ? defaultOrganization.id : undefined);
    if (organizationId) productOrganizations.set(product.id, organizationId);
  });

  const migrated: Row = { ...workspace, organizations, settings, profile, users };
  organizationCollections.forEach((collection) => {
    migrated[collection] = (workspace[collection] || []).map((record: Row) => {
      const organizationId = record.organizationId
        || productOrganizations.get(record.product)
        || organizationBySite.get(normalizedSite(record.site))
        || (collection === 'products' && organizations.length === 1 ? defaultOrganization.id : undefined);
      return organizationId ? { ...record, organizationId } : { ...record };
    });
  });

  return migrated;
}

export function resolveSessionUser(workspace: Row, sessionId: string): Row | null {
  if (!sessionId || sessionId === 'signed-out') return null;

  const profile = workspace.profile || {};
  if (sessionId === 'admin' || sessionId === profile.id) {
    const account = (workspace.users || []).find((user: Row) => user.id === profile.id || user.email?.toLowerCase() === profile.email?.toLowerCase());
    const resolved = {
      ...profile,
      ...account,
      id: profile.id || 'U-ADMIN',
      role: profile.role === 'SuperAdmin' ? 'SuperAdmin' : 'Portal Admin',
      organizationId: profile.role === 'SuperAdmin' ? null : (account?.organizationId || profile.organizationId || defaultOrganizationId),
      status: account?.status || profile.status || 'Active',
    };
    const organization = resolved.role === 'SuperAdmin' ? { status: 'Active' } : (workspace.organizations || []).find((item: Row) => item.id === resolved.organizationId);
    return resolved.status === 'Active' && organization?.status === 'Active' ? resolved : null;
  }

  const user = (workspace.users || []).find((account: Row) => account.id === sessionId);
  if (!user || user.status !== 'Active') return null;
  if (user.role === 'SuperAdmin') return user;

  const organization = (workspace.organizations || []).find((item: Row) => item.id === user.organizationId);
  return organization?.status === 'Active' ? user : null;
}

export function organizationView(workspace: Row, organizationId: string, user: Row): Row {
  const isSuperAdmin = user?.role === 'SuperAdmin';
  const permitted = isSuperAdmin || user?.organizationId === organizationId;
  const organization = (workspace.organizations || []).find((item: Row) => item.id === organizationId);
  const canOperate = permitted && organization?.status === 'Active';
  const view: Row = {
    ...workspace,
    profile: user,
    organizations: isSuperAdmin
      ? [...(workspace.organizations || [])]
      : (workspace.organizations || []).filter((item: Row) => item.id === user?.organizationId),
    users: (workspace.users || []).filter((account: Row) => isSuperAdmin || account.organizationId === user?.organizationId),
    activeOrganizationId: organizationId,
  };

  organizationCollections.forEach((collection) => {
    view[collection] = canOperate
      ? (workspace[collection] || []).filter((record: Row) => record.organizationId === organizationId)
      : [];
  });

  const shiftIds = new Set((view.shifts || []).map((shift: Row) => shift.id));
  view.allocations = Object.fromEntries(
    Object.entries(workspace.allocations || {}).filter(([shiftId]) => shiftIds.has(shiftId)),
  );

  return view;
}

export function mergeOrganizationView(workspace: Row, next: Row, organizationId: string, globalAdmin: boolean): Row {
  const merged: Row = { ...workspace };
  const existingOrganizationIds = new Set((workspace.organizations || []).map((organization: Row) => organization.id));
  const newOrganizationIds = new Set(
    globalAdmin
      ? (next.organizations || []).filter((organization: Row) => !existingOrganizationIds.has(organization.id)).map((organization: Row) => organization.id)
      : [],
  );

  if (globalAdmin) {
    merged.organizations = [...(next.organizations || [])];
    merged.users = [...(next.users || [])];
  } else {
    const otherOrganizations = (workspace.users || []).filter((user: Row) => user.organizationId !== organizationId);
    const organizationUsers = (next.users || []).filter((user: Row) => user.organizationId === organizationId);
    merged.users = [...organizationUsers, ...otherOrganizations];
  }

  organizationCollections.forEach((collection) => {
    const unrelated = (workspace[collection] || []).filter((record: Row) => record.organizationId !== organizationId);
    const selected = (next[collection] || []).filter((record: Row) =>
      record.organizationId === organizationId
      || (globalAdmin && collection === 'settings' && newOrganizationIds.has(record.organizationId)),
    );
    merged[collection] = [...selected, ...unrelated];
  });

  const currentShiftIds = new Set(
    (workspace.shifts || [])
      .filter((shift: Row) => shift.organizationId === organizationId)
      .map((shift: Row) => shift.id),
  );
  const nextShiftIds = new Set(
    (next.shifts || [])
      .filter((shift: Row) => shift.organizationId === organizationId)
      .map((shift: Row) => shift.id),
  );
  const allocations = Object.entries(workspace.allocations || {})
    .filter(([shiftId]) => !currentShiftIds.has(shiftId));
  const selectedAllocations = Object.entries(next.allocations || {})
    .filter(([shiftId]) => nextShiftIds.has(shiftId));
  merged.allocations = Object.fromEntries([...allocations, ...selectedAllocations]);

  if (next.profile?.id === workspace.profile?.id) {
    // Preserve SuperAdmin role and organizationId when merging
    if (workspace.profile?.role === 'SuperAdmin') {
      merged.profile = { ...workspace.profile, ...next.profile, role: 'SuperAdmin', organizationId: null };
    } else {
      merged.profile = { ...workspace.profile, ...next.profile };
    }
  } else if (next.profile?.id) {
    merged.users = merged.users.map((user: Row) => {
      if (user.id === next.profile.id) {
        // Preserve SuperAdmin when updating users
        if (user.role === 'SuperAdmin') {
          return { ...user, ...next.profile, role: 'SuperAdmin', organizationId: null };
        }
        return { ...user, ...next.profile };
      }
      return user;
    });
  }
  if (merged.profile?.id) {
    merged.users = merged.users.map((user: Row) => {
      if (user.id === merged.profile.id) {
        // Preserve SuperAdmin when syncing profile to users
        if (merged.profile.role === 'SuperAdmin') {
          return { ...user, ...merged.profile, role: 'SuperAdmin', organizationId: null };
        }
        return { ...user, ...merged.profile };
      }
      return user;
    });
  }

  return merged;
}